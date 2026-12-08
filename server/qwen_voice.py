"""Serve Qwen voice clone requests on an isolated binary stdin/stdout pipe."""

import base64
from collections import OrderedDict
import gc
import hashlib
import io
import json
import os
import struct
import sys
import wave


MAX_REFERENCE = 8 * 1024 * 1024
MAX_REQUEST = 4 * ((MAX_REFERENCE + 2) // 3) + 16 * 1024
MAX_PROMPTS = 4
LANGUAGES = {"zh-CN": "Chinese", "en-US": "English"}


class VoiceRuntime:
    def __init__(self, model_path, device):
        import numpy as np
        import torch
        from qwen_tts import Qwen3TTSModel

        self.numpy = np
        self.prompts = OrderedDict()

        def load(target, dtype):
            return Qwen3TTSModel.from_pretrained(
                model_path,
                device_map=target,
                dtype=dtype,
                attn_implementation="sdpa",
                local_files_only=True,
                use_safetensors=True,
            )

        cuda = device != "cpu" and torch.cuda.is_available()
        if device == "cuda" and not cuda:
            raise RuntimeError("CUDA unavailable")
        if cuda:
            dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
            try:
                self.model = load("cuda:0", dtype)
                return
            except torch.cuda.OutOfMemoryError:
                if device == "cuda":
                    raise
            gc.collect()
            torch.cuda.empty_cache()

        torch.set_num_threads(min(8, os.cpu_count() or 1))
        self.model = load("cpu", torch.float32)

    def prompt(self, reference, transcript):
        digest = hashlib.sha256(reference)
        digest.update(b"\x00")
        digest.update(transcript.encode("utf-8"))
        key = digest.digest()
        if key in self.prompts:
            self.prompts.move_to_end(key)
            return self.prompts[key]

        with wave.open(io.BytesIO(reference), "rb") as audio:
            frames = audio.getnframes()
            rate = audio.getframerate()
            channels = audio.getnchannels()
            if not (1 <= channels <= 2 and 8000 <= rate <= 48000 and rate <= frames <= 30 * rate
                    and audio.getsampwidth() == 2 and audio.getcomptype() == "NONE"):
                raise ValueError("Unsupported reference format")
            pcm = audio.readframes(frames)
        samples = self.numpy.frombuffer(pcm, dtype="<i2").astype(self.numpy.float32)
        if channels == 2:
            samples = samples.reshape(-1, channels).mean(axis=1)
        samples /= 32768.0
        prompt = self.model.create_voice_clone_prompt(ref_audio=(samples, rate), ref_text=transcript)
        self.prompts[key] = prompt
        if len(self.prompts) > MAX_PROMPTS:
            self.prompts.popitem(last=False)
        return prompt

    def synthesize(self, request):
        reference = base64.b64decode(request["referenceAudio"], validate=True)
        if len(reference) > MAX_REFERENCE:
            raise ValueError("Reference exceeds size limit")
        prompt = self.prompt(reference, request["referenceText"])
        samples, rate = self.model.generate_voice_clone(
            text=request["text"],
            language=LANGUAGES[request["language"]],
            voice_clone_prompt=prompt,
            max_new_tokens=2048,
        )
        clip = self.numpy.asarray(samples[0])
        if clip.ndim != 1 or not clip.size or not self.numpy.all(self.numpy.isfinite(clip)):
            raise ValueError("Empty or invalid output")
        pcm = self.numpy.rint(self.numpy.clip(clip, -1.0, 32767 / 32768) * 32768).astype("<i2")
        output = io.BytesIO()
        with wave.open(output, "wb") as audio:
            audio.setparams((1, 2, int(rate), 0, "NONE", "not compressed"))
            audio.writeframes(pcm.tobytes())
        return output.getvalue()


def send(pipe, kind, data=b""):
    pipe.write(struct.pack(">cI", kind, len(data)))
    pipe.write(data)
    pipe.flush()


def serve(pipe, model, device):
    try:
        runtime = VoiceRuntime(model, device)
    except Exception as error:
        print(f"Qwen voice worker startup: {type(error).__name__}", file=sys.stderr)
        send(pipe, b"U")
        return

    send(pipe, b"R")
    source = sys.stdin.buffer
    while length := source.read(4):
        if len(length) != 4:
            return
        size, = struct.unpack(">I", length)
        if not 0 < size <= MAX_REQUEST:
            return
        payload = source.read(size)
        if len(payload) != size:
            return
        try:
            sample = runtime.synthesize(json.loads(payload))
        except Exception as error:
            print(f"Qwen voice worker synthesis: {type(error).__name__}", file=sys.stderr)
            send(pipe, b"E")
        else:
            send(pipe, b"W", sample)
            del sample
        finally:
            del payload


if __name__ == "__main__":
    # Reserve the original stdout for protocol frames, including when libraries print natively.
    with os.fdopen(os.dup(sys.stdout.fileno()), "wb") as protocol:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        serve(protocol, sys.argv[1], sys.argv[2])

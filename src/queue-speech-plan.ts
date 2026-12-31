import { resolveAudioQueue, stationMismatch, type AudioAsset, type AudioLibraryState, type AudioQueueContext, type AudioQueueItem, type QueueAnnouncementRole } from './audio-library';
import type { VoiceLanguage } from './voice-profiles';
import { pronunciationRun, type PronunciationRun } from './station-pronunciation';

type SpeechCue = { role: QueueAnnouncementRole; language: VoiceLanguage };
type NameKind = 'station' | 'terminal';
export type QueueSpeechInsertion = ({ beforeId: string; afterId?: never } | { afterId: string; beforeId?: never }) & PronunciationRun & {
  /** Omit this dependent arrival ending if the station name could not be rendered. */
  recordedSuffixId?: string;
  language: VoiceLanguage;
  kind: NameKind | 'door' | 'transfer';
  volume: number;
  /** The transfer suffix completes this recording. Skip its prefix if synthesis fails. */
  recordedPrefix?: true;
  clipPrefix?: string;
};

export function insertionAnchor(speech: QueueSpeechInsertion): string {
  return speech.beforeId ?? speech.afterId;
}

const cueAliases: Record<VoiceLanguage, Record<QueueAnnouncementRole, readonly string[]>> = {
  'zh-CN': {
    'station-prefix': ['下一站', '下一站是', '前方站', '前方到站', '前方到站是', '列车即将到达', '即将到达', '到达', '已到达', '已经到达', '本站是', '站名前缀', '下一站前缀', '到站前缀'],
    'station-suffix': ['到了', '到站了', '站到了', '已到站', '已经到站', '站名后缀', '到站后缀'],
    'terminal-prefix': ['终点站是', '本次终点站', '本次列车终点站', '本次列车终点站为', '本次列车开往', '终点站前缀', '终点前缀'],
    'terminal-marker': ['终点站', '下一站终点站', '到达终点站', '已到达终点站', '本站是终点站'],
    'transfer-prefix': ['可换乘', '可以换乘', '本站可换乘', '可转乘', '换乘前缀'],
    'transfer-complete': ['完整换乘播报', '完整换乘提示', '已含换乘线路', '换乘整句'],
    'station-complete': ['完整站名', '已含站名', '含站名', '完整下一站', '完整到站', '下一站整句', '到站整句'],
    'terminal-complete': ['完整终点站', '完整终点站名', '已含终点站名', '含终点站名', '终点站整句'],
    'door-left': ['开左边门', '开左侧门', '左侧开门', '左边开门', '左侧车门打开', '左侧车门将打开'],
    'door-right': ['开右边门', '开右侧门', '右侧开门', '右边开门', '右侧车门打开', '右侧车门将打开'],
  },
  'en-US': {
    'station-prefix': ['Next station', 'Next station is', 'Next stop', 'Next stop is', 'We are now at', "We're now at", 'Arriving at', 'We are arriving at', "We're arriving at", 'Now arriving at', 'We have arrived at', 'Station prefix', 'Arrival prefix'],
    'station-suffix': ['Station suffix', 'Arrival suffix', 'has been reached'],
    'terminal-prefix': ['Terminal station is', 'This train is bound for', 'This train terminates at', 'This train will terminate at', 'Terminal prefix'],
    'terminal-marker': ['Terminal', 'Terminal station', 'The terminal station', 'Terminus', 'The terminus', 'Final stop', 'The final stop', 'Final station', 'Last stop', 'The last stop', 'Terminal stop', 'Next stop is the terminal station', 'We are now at the terminal station', "We're now at the terminal station"],
    'transfer-prefix': ['You can transfer', 'You can transfer to', 'Transfer to', 'Transfer prefix'],
    'transfer-complete': ['Complete transfer announcement', 'Full transfer announcement', 'Includes transfer lines'],
    'station-complete': ['Complete station name', 'Full station name', 'Includes station name', 'Complete station announcement', 'Complete arrival announcement'],
    'terminal-complete': ['Complete terminal name', 'Full terminal name', 'Includes terminal name', 'Complete terminal announcement'],
    'door-left': ['Doors will open on the left', 'Doors open on the left', 'Left doors will open', 'Open left doors', 'Doors will open on the left side'],
    'door-right': ['Doors will open on the right', 'Doors open on the right', 'Right doors will open', 'Open right doors', 'Doors will open on the right side'],
  },
};

const normalizeNote = (note: string) => note.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu, '');
const cuesByNote = new Map<string, SpeechCue>();
for (const language of ['zh-CN', 'en-US'] as const) {
  for (const [role, aliases] of Object.entries(cueAliases[language])) {
    for (const alias of aliases) cuesByNote.set(normalizeNote(alias), { role: role as QueueAnnouncementRole, language });
  }
}

function identifyRecording(item: AudioQueueItem, asset?: AudioAsset) {
  if (item.announcementRole === 'none') return {};
  const note = item.note?.trim() || asset?.metadata.note || '';
  const normalized = normalizeNote(note);
  const inferred = cuesByNote.get(normalized);
  const metadataLanguage = asset?.metadata.language.trim() ?? '';
  const language = item.announcementLanguage ?? inferred?.language ?? (
    /^(?:英语|英文|english|en(?:-[a-z0-9]+)*)$/i.test(metadataLanguage) ? 'en-US' :
    /^(?:中文|汉语|普通话|国语|chinese|mandarin|zh(?:-[a-z0-9]+)*)$/i.test(metadataLanguage) ? 'zh-CN' :
    item.announcementRole === 'station-suffix' ? 'zh-CN' : undefined
  );
  // If only the purpose was selected, assume the recording says "You can transfer".
  // An exact note including the final "to" prevents us from saying it twice.
  const includesTransferTo = inferred?.role === 'transfer-prefix' && normalized.endsWith('to');
  return { role: item.announcementRole ?? inferred?.role, language, includesTransferTo };
}

export function getQueueSpeechCue(item: AudioQueueItem, asset?: AudioAsset): SpeechCue | undefined {
  const { role, language } = identifyRecording(item, asset);
  return role && language ? { role, language } : undefined;
}

export function planQueueSpeech(library: AudioLibraryState, context: AudioQueueContext, reasons?: Map<string, string>): {
  queue: AudioQueueItem[];
  insertions: QueueSpeechInsertion[];
  skippedWrongDoors?: VoiceLanguage[];
} {
  const queue = resolveAudioQueue(library.queue, context);
  if (!library.aiSupplement?.[context.phase]) return { queue, insertions: [] };

  const assets = new Map(library.assets.map(asset => [asset.id, asset]));
  const doorRole = context.doorSide ? `door-${context.doorSide}` : undefined;
  const terminalStop = context.isTerminal ?? (!!context.station.trim() && context.station.trim() === context.terminal?.trim());
  const skipped = new Set<string>();
  const skip = (id: string, reason: string) => { skipped.add(id); reasons?.set(id, reason); };
  const present = new Set<string>();
  const recordedTerminals = new Set<VoiceLanguage>();
  const lastRecording = new Map<VoiceLanguage, AudioQueueItem>();
  const lastWrongDoor = new Map<VoiceLanguage, AudioQueueItem>();
  const nameCues: { item: AudioQueueItem; language: VoiceLanguage; kind: NameKind; before?: boolean }[] = [];
  const arrivalEndings = new Map<VoiceLanguage, string>();
  const terminalMarkers = new Set<VoiceLanguage>();
  const transferPrefixes = new Map<VoiceLanguage, { item: AudioQueueItem; text: string }>();
  let adjacentStationPrefix: typeof nameCues[number] | undefined;

  const recordings = queue.map(item => {
    const asset = assets.get(item.assetId);
    const cue = asset?.blob.size && !stationMismatch(item, context) ? identifyRecording(item, asset) : null;
    if (cue?.role === 'transfer-complete' && cue.language && item.volume > 0)
      present.add(`${cue.language}:transfer`);
    return { item, cue };
  });
  for (const { item, cue } of recordings) {
    if (!cue) {
      if (item.volume > 0) adjacentStationPrefix = undefined;
      continue;
    }
    const { role, language, includesTransferTo } = cue;
    if (role === 'terminal-marker') {
      if (!terminalStop || (language && terminalMarkers.has(language))) {
        skip(item.id, !terminalStop ? '当前场景不是终点' : '同语种已有终点提示');
        continue;
      }
      if (language && item.volume > 0) terminalMarkers.add(language);
    }
    const field = language === 'en-US' ? 'english' : 'chinese';
    if (role === 'transfer-prefix' || role === 'transfer-complete') {
      const full = context.transfer?.full[field];
      if (!full || (role === 'transfer-prefix' && language && present.has(`${language}:transfer`))) {
        skip(item.id, !full ? '当前场景没有换乘提示' : '同语种已录好完整换乘提示');
        continue;
      }
      if (role === 'transfer-prefix') {
        const suffix = context.transfer?.afterPrefix[field];
        // An exit-only change needs the complete explanation in place of "You can transfer".
        if (!suffix) skip(item.id, '出站换乘需改播完整说明');
        if (language && item.volume > 0) {
          if (transferPrefixes.has(language)) {
            skip(item.id, '同语种已有换乘前缀');
            continue;
          }
          const text = suffix && language === 'en-US' && !includesTransferTo ? `to ${suffix}` : suffix || full;
          transferPrefixes.set(language, { item, text });
        }
      }
    }
    if (doorRole && (role === 'door-left' || role === 'door-right') && role !== doorRole) {
      skip(item.id, '开门方向与当前场景不符');
      if (language && item.volume > 0) {
        lastWrongDoor.set(language, item);
        adjacentStationPrefix = undefined;
      }
      continue;
    }
    if (item.volume <= 0) continue;
    const precedingPrefix = adjacentStationPrefix;
    adjacentStationPrefix = undefined;
    if (!language) continue;
    if (role === 'station-suffix') {
      if (arrivalEndings.has(language)) {
        skip(item.id, '同语种已有到站后缀');
        continue;
      }
      arrivalEndings.set(language, item.id);
      nameCues.push({ item, language, kind: 'station', before: true });
    }
    lastRecording.set(language, item);
    if (role === 'station-complete') present.add(`${language}:station`);
    if (role === 'terminal-complete') {
      present.add(`${language}:terminal`);
      recordedTerminals.add(language);
    }
    if (role === doorRole && doorRole) present.add(`${language}:door`);
    if (role === 'station-prefix' || role === 'terminal-prefix' || role === 'terminal-marker') {
      if (role === 'terminal-marker' && precedingPrefix?.language === language) {
        // "下一站" + "终点站" + generated name. Preserve the recordings' order.
        precedingPrefix.item = item;
      } else {
        const prefix: typeof nameCues[number] = { item, language, kind: role === 'terminal-prefix' ? 'terminal' : 'station' };
        nameCues.push(prefix);
        if (role === 'station-prefix') adjacentStationPrefix = prefix;
      }
    }
  }

  const insertions: QueueSpeechInsertion[] = [];
  for (const { item, language, kind, before } of nameCues) {
    const names = language === 'zh-CN' ? { station: context.station, terminal: context.terminal }
      : { station: context.stationEn, terminal: context.terminalEn };
    const name = names[kind]?.trim() ?? '';
    const key = `${language}:${kind}`;
    const namesTerminalStop = kind === 'station' && terminalStop;
    if (present.has(key) || (namesTerminalStop && name && name === names.terminal?.trim() && recordedTerminals.has(language))) continue;
    const pronunciation = context.pronunciation?.[kind][language];
    const reading = pronunciation?.text ? pronunciation : { text: name };
    const prefix = namesTerminalStop && reading.text && !terminalMarkers.has(language)
      ? (language === 'zh-CN' ? '终点站，' : 'the terminal station, ') : '';
    const run = pronunciationRun(reading, prefix);
    // A preceding station/terminal prefix and a following “到了” share one name.
    const recordedSuffixId = kind === 'station' && arrivalEndings.get(language);
    insertions.push({ ...(before ? { beforeId: item.id } : { afterId: item.id }), language, ...run, kind, volume: item.volume,
      ...(recordedSuffixId ? { recordedSuffixId } : {}),
      ...(run.clipId && prefix ? { clipPrefix: prefix } : {}) });
    present.add(key);
  }

  const anchors = new Map([...lastRecording, ...lastWrongDoor]);
  for (const [language, item] of anchors) {
    const field = language === 'zh-CN' ? 'chinese' : 'english';
    const prefix = transferPrefixes.get(language);
    const transferText = prefix?.text ?? context.transfer?.full[field];
    const transferAnchor = prefix?.item ?? lastRecording.get(language) ?? item;
    const transfer: QueueSpeechInsertion | undefined = transferText && !present.has(`${language}:transfer`)
      ? { afterId: transferAnchor.id, language, text: transferText, kind: 'transfer', volume: transferAnchor.volume,
        ...(prefix && !skipped.has(prefix.item.id) ? { recordedPrefix: true } : {}) }
      : undefined;
    // A recorded transfer prefix always needs its suffix immediately. When both
    // announcements are synthetic, keep the operating line's normal order.
    const transferFirst = !!prefix || context.transfer?.beforeDoor;
    if (transfer && transferFirst) insertions.push(transfer);
    if (context.doorSide && !present.has(`${language}:door`)) {
      const text = language === 'zh-CN' ? `开${context.doorSide === 'left' ? '左' : '右'}边门。`
        : `Doors will open on the ${context.doorSide}.`;
      insertions.push({ afterId: item.id, language, text, kind: 'door', volume: item.volume });
    }
    if (transfer && !transferFirst) insertions.push(transfer);
  }

  const order = new Map(queue.map((item, index) => [item.id, index]));
  insertions.sort((a, b) => order.get(insertionAnchor(a))! - order.get(insertionAnchor(b))!);
  return {
    queue: queue.filter(item => !skipped.has(item.id)), insertions,
    ...(lastWrongDoor.size ? { skippedWrongDoors: [...lastWrongDoor.keys()] } : {}),
  };
}

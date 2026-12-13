/** 导入全局样式并将 React 应用挂载到网页。 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './settings.css';
import './preview.css';
import './dialogs.css';
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

// main.jsx – mounts the app. Providers hold the loaded record and the user's settings.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './theme/index.css';
import App from './App.jsx';
import { RecordProvider, useRecord } from './state/RecordContext.jsx';
import { SettingsProvider, settingsScope } from './state/SettingsContext.jsx';

/** Settings are per project: a new key remounts the provider with that project's saved choices. */
function ProjectSettings({ children }) {
  const { record } = useRecord();
  const scope = settingsScope(record);
  return <SettingsProvider key={scope} scope={scope}>{children}</SettingsProvider>;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RecordProvider>
      <ProjectSettings>
        <App />
      </ProjectSettings>
    </RecordProvider>
  </StrictMode>,
);

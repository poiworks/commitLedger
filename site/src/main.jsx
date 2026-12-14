// main.jsx – mounts the app. Providers hold the loaded record and the user's settings.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './theme/index.css';
import App from './App.jsx';
import { RecordProvider, useRecord } from './state/RecordContext.jsx';
import { SettingsProvider, settingsScope } from './state/SettingsContext.jsx';
import { recordId } from './features/verify/verify.js';

/**
 * Settings are per project: a new key remounts the provider with that
 * project's saved choices. A record that came out of a PDF is someone else's:
 * it's shown read-only with the view settings attached to the PDF, and
 * nothing is saved in this browser.
 */
function ProjectSettings({ children }) {
  const { record, pdfs, view } = useRecord();
  if (record && pdfs?.length) {
    return <SettingsProvider key={`pdf:${recordId(record)}`} scope="viewer" view={view || {}}>{children}</SettingsProvider>;
  }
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

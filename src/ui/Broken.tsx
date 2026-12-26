import { useEffect, useState } from 'react';
import { isApp, isPhone, start, thisDevice, useConnection } from '~/lib/connection';

/** The data file exists but can't be opened. Starting empty would look as if everything were lost. */
export function Broken() {
  const { problem } = useConnection(), [busy, setBusy] = useState(false), [path, setPath] = useState(''), [note, setNote] = useState('');
  useEffect(() => {
    if (!isApp || isPhone) return; // on a phone nobody can go there
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke<string>('data_path').then(setPath)).catch(() => {});
  }, []);
  const copy = async () => { try { await navigator.clipboard.writeText(path); setNote('Path copied.'); } catch { setNote('Could not copy path.'); } };
  const open = async () => { try { const { invoke } = await import('@tauri-apps/api/core'); await invoke('open_data_folder'); } catch { setNote('Could not open folder.'); } };
  return (
    <div className="mx-auto grid w-full max-w-[1360px] flex-1 content-center gap-4 px-5 wide:px-12">
      <h1 className="text-balance text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.04] tracking-[-0.035em]">Bulbhouse can’t open its data</h1>
      <p className="max-w-[34em] text-pretty text-muted">Your lights are saved in a file on {thisDevice}, and something keeps it from being read. Nothing has been changed. Restarting {isPhone ? 'the phone' : 'the computer'} often helps.</p>
      {problem && <p className="max-w-[34em] break-words text-sm text-muted">{problem}</p>}
      {path && <p className="max-w-[44em] break-words text-sm text-muted">{path}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="fill solid" disabled={busy} onClick={() => { setBusy(true); start().catch(() => {}).finally(() => setBusy(false)); }}>{busy ? 'Trying…' : 'Try again'}</button>
        {path && <button type="button" className="fill" onClick={() => void copy()}>Copy path</button>}
        {isApp && !isPhone && <button type="button" className="fill" onClick={() => void open()}>Open folder</button>}
      </div>
      {note && <p role="status" className="text-sm text-muted">{note}</p>}
    </div>
  );
}

import { useState } from 'react';
import { api, download, readFileBase64, errorText } from '../api.js';
import { useApi } from '../hooks.js';
import { useApp } from '../app-context.jsx';
import { Button, Card, Empty, FileButton, Avatar } from './ui.jsx';
import { Icon } from './icons.jsx';
import { dateTime, relTime } from '../format.js';

/** Comments + supporting documents for a recon, journal or task. */
export function Collab({ ownerType, ownerId, locked }) {
  const { user, toast } = useApp();
  const comments = useApi(`/comments?owner_type=${ownerType}&owner_id=${ownerId}`);
  const files = useApi(`/attachments?owner_type=${ownerType}&owner_id=${ownerId}`);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const readOnly = user.role === 'auditor';

  const post = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api.post('/comments', { owner_type: ownerType, owner_id: ownerId, body: text });
      setText('');
      comments.reload();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  const upload = async (file) => {
    if (file.size > 10 * 1024 * 1024) return toast('Files must be 10 MB or smaller', 'error');
    setBusy(true);
    try {
      const data = await readFileBase64(file);
      await api.post('/attachments', { owner_type: ownerType, owner_id: ownerId, filename: file.name, mime: file.type, data });
      toast(`${file.name} attached`);
      files.reload();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  return (
    <div className="stack">
      <Card
        title="Supporting documents"
        actions={!readOnly && !locked && <FileButton onFile={upload} busy={busy}>Attach file</FileButton>}
      >
        {files.data?.length ? (
          <ul className="file-list">
            {files.data.map((f) => (
              <li key={f.id}>
                <Icon name="file" size={16} />
                <button className="link" onClick={() => download(`/attachments/${f.id}/download`, f.filename).catch((e) => toast(errorText(e), 'error'))}>
                  {f.filename}
                </button>
                <span className="muted small">
                  {Math.max(1, Math.round(f.size / 1024))} KB · {f.uploaded_by_name} · {relTime(f.uploaded_at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No documents attached yet.</p>
        )}
      </Card>
      <Card title="Comments">
        {comments.data?.length ? (
          <ul className="comments">
            {comments.data.map((c) => (
              <li key={c.id}>
                <Avatar name={c.user_name} size={26} />
                <div>
                  <div className="small">
                    <strong>{c.user_name}</strong> <span className="muted" title={dateTime(c.created_at)}>{relTime(c.created_at)}</span>
                  </div>
                  <div className="comment-body">{c.body}</div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No comments yet.</p>
        )}
        {!readOnly && (
          <div className="comment-form">
            <textarea rows={2} placeholder="Add a comment for preparers, reviewers or auditors…" value={text} onChange={(e) => setText(e.target.value)} />
            <Button size="sm" busy={busy} disabled={!text.trim()} onClick={post}>Comment</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Per-object activity trail from the hash-chained audit log. */
export function History({ entries }) {
  if (!entries?.length) return <Empty icon="audit" title="No activity yet" />;
  return (
    <ol className="timeline">
      {entries.map((h) => (
        <li key={h.id}>
          <span className="tl-dot" />
          <div>
            <div className="small">
              <strong>{h.actor_name || 'System'}</strong> <span className="muted">{dateTime(h.ts)}</span>
            </div>
            <div>{h.summary}</div>
            <code className="hash" title={h.hash}>#{h.hash.slice(0, 12)}</code>
          </div>
        </li>
      ))}
    </ol>
  );
}

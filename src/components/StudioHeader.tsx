import { Download, Loader2, Maximize2, TreePine } from 'lucide-react';
interface Props {
  ready: boolean;
  busy: boolean;
  onImmersive: () => void;
  onSave: () => void;
  onReplay?: () => void;
}
export function StudioHeader({ ready, busy, onImmersive, onSave, onReplay }: Props) {
  const brand = <><TreePine size={22} strokeWidth={1.2} /><span>Christmas <em>Atelier</em></span></>;
  return (
    <header className="studio-header">
      {onReplay ? <button type="button" className="studio-brand" onClick={onReplay} aria-label="重播入场" title="重播入场">{brand}</button> : <div className="studio-brand">{brand}</div>}
      <div className="header-actions">
        <button
          type="button"
          className="studio-icon"
          disabled={!ready}
          onClick={onImmersive}
          aria-label="全屏浏览"
          title="全屏浏览"
        >
          <Maximize2 size={18} />
        </button>
        <button
          type="button"
          className="studio-icon save-scene"
          disabled={!ready || busy}
          aria-busy={busy}
          onClick={onSave}
          aria-label="保存画面"
          title={busy ? '正在保存高清画面' : '保存高清画面'}
        >
          {busy ? (
            <Loader2 className="spin" size={17} />
          ) : (
            <Download size={18} />
          )}
        </button>
      </div>
    </header>
  );
}

interface Props {
  isSide: boolean;
  disabled: boolean;
  panelOpen: boolean;
  onToggleKind: () => void;
  onTogglePanel: () => void;
}

export function ChatControls({ isSide, disabled, panelOpen, onToggleKind, onTogglePanel }: Props) {
  return (
    <div className="chat-controls">
      <fieldset className="kind-switch" aria-label="对话类型">
        <button
          type="button"
          className="ghost"
          aria-pressed={!isSide}
          disabled={disabled}
          onClick={() => {
            if (isSide) onToggleKind();
          }}
        >
          剧情
        </button>
        <button
          type="button"
          className="ghost"
          aria-pressed={isSide}
          disabled={disabled}
          onClick={() => {
            if (!isSide) onToggleKind();
          }}
        >
          世界管理员
        </button>
      </fieldset>
      <button
        type="button"
        className="ghost panel-toggle"
        disabled={disabled}
        title="场景、阵容、记忆与提示词"
        aria-label="阵容面板"
        aria-expanded={panelOpen}
        onClick={onTogglePanel}
      >
        阵容
      </button>
    </div>
  );
}

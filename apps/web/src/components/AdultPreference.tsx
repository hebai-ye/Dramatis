import { useRef, useState } from 'react';
import { setAdultEnabled, useAdultEnabled } from '../lib/adult-content';
import { activeDbName } from '../lib/db';

export function AdultPreference() {
  const account = activeDbName();
  const enabled = useAdultEnabled(account);
  const dialog = useRef<HTMLDialogElement>(null);
  const [age, setAge] = useState(false);
  const [read, setRead] = useState(false);
  const [error, setError] = useState('');
  function apply(value: boolean) {
    if (value && !(age && read)) return;
    try {
      setAdultEnabled(account, value);
      setError('');
      dialog.current?.close();
    } catch {
      setError('无法保存设置，请检查浏览器存储权限。');
    }
  }
  return (
    <div className="adult-preference">
      <button
        type="button"
        className="ghost"
        role="switch"
        aria-label="成人内容"
        aria-checked={enabled}
        onClick={() => {
          setError('');
          if (enabled) apply(false);
          else {
            setAge(false);
            setRead(false);
            dialog.current?.showModal();
          }
        }}
      >
        <span>成人内容 · 18+</span>
        <span className="adult-switch">{enabled ? '已开启' : '已关闭'}</span>
      </button>
      {error && enabled && <p role="alert">{error}</p>}
      <dialog
        ref={dialog}
        className="adult-consent"
        aria-labelledby="adult-heading"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <h2 id="adult-heading">开启成人内容？</h2>
        <p>仅限年满 18 周岁并达到所在地法定成年年龄的用户。</p>
        <p>
          开启后，素材浏览器的角色卡、世界书、排行、搜索、预览和网页档案中可能出现露骨的性描写、裸露图片及其他成人内容。原站分级可能不准确。
        </p>
        <p>
          本机当前账号会记住此选择。你可以在设置中随时关闭。关闭不会删除已导入的素材和聊天记录，第三方网页由原站管理。
        </p>
        <label>
          <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
          我确认已满 18 周岁，且已达到所在地法定成年年龄
        </label>
        <label>
          <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />
          我已阅读并理解以上告知，自愿查看成人内容
        </label>
        {error && !enabled && <p role="alert">{error}</p>}
        <div className="save-bar">
          <button className="ghost" type="button" onClick={() => dialog.current?.close()}>
            取消
          </button>
          <button type="button" disabled={!age || !read} onClick={() => apply(true)}>
            确认开启
          </button>
        </div>
      </dialog>
    </div>
  );
}

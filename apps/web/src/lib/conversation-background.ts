import { type Conversation, type ConversationId, conversationBackdropKey } from '@dramatis/core';
import { useCallback, useEffect, useState } from 'react';
import type { DramatisDb } from './db';

export function useConversationBackgrounds(db: DramatisDb | null, conversations: readonly Conversation[]) {
  const scope = JSON.stringify(conversations.map((c) => c.id));
  const [loaded, setLoaded] = useState<{ db: DramatisDb; values: Map<ConversationId, string> }>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!db) return;
    let current = true;
    const ids: ConversationId[] = JSON.parse(scope);
    setError('');
    void Promise.all(
      ids.map(async (id) => [id, (await db.repository.getMeta<string>(conversationBackdropKey(id))) ?? ''] as const),
    )
      .then((entries) => {
        if (current) setLoaded({ db, values: new Map(entries) });
      })
      .catch(() => {
        if (current) setError('未能读取对话背景，暂用全局背景。');
      });
    return () => {
      current = false;
    };
  }, [db, scope]);
  const save = useCallback(
    async (id: ConversationId, image: string) => {
      if (!db) throw new Error('本机数据库尚未就绪');
      if (image) await db.repository.setMeta(conversationBackdropKey(id), image);
      else await db.repository.deleteMeta(conversationBackdropKey(id));
      setLoaded((prev) => (prev?.db === db ? { db, values: new Map(prev.values).set(id, image) } : prev));
    },
    [db],
  );
  return { values: loaded?.db === db ? loaded?.values : undefined, save, error };
}

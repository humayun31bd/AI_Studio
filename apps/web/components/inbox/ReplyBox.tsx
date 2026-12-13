'use client';
import { useState } from 'react';

/** Reply composer: saved replies insert text, AI draft prefills, live character count vs channel limit. */
export function ReplyBox(props: { bn: boolean; limit: number; aiDraft: string | null; templates: { id: string; title: string; body: string }[]; disabled: boolean; contactName?: string | null }) {
  const T = (en: string, b: string) => (props.bn ? b : en);
  const [text, setText] = useState(props.aiDraft?.replace(/^⚠[^\n]*\n/, '') ?? '');
  const [fromAi, setFromAi] = useState(!!props.aiDraft);
  const over = text.length > props.limit;
  return (
    <div className="space-y-1">
      {props.aiDraft?.startsWith('⚠') && <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">{props.aiDraft.split('\n')[0]}</p>}
      <textarea
        name="text"
        rows={4}
        className="input w-full"
        value={text}
        disabled={props.disabled}
        onChange={(e) => setText(e.target.value)}
        placeholder={T('Write a reply…', 'উত্তর লিখুন…')}
        aria-label={T('Reply', 'উত্তর')}
      />
      <input type="hidden" name="aiDrafted" value={fromAi ? '1' : ''} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {props.templates.length > 0 && (
          <select
            className="input py-0.5"
            aria-label={T('Saved replies', 'সংরক্ষিত উত্তর')}
            value=""
            onChange={(e) => {
              const t = props.templates.find((x) => x.id === e.target.value);
              if (t) setText((cur) => (cur ? `${cur}\n` : '') + t.body.replaceAll('{name}', props.contactName ?? ''));
            }}
          >
            <option value="">{T('Insert saved reply…', 'সংরক্ষিত উত্তর…')}</option>
            {props.templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        )}
        {fromAi && <span className="badge bg-purple-100 text-purple-800">AI {T('draft, check before sending', 'খসড়া, পাঠানোর আগে দেখুন')} <button type="button" className="ml-1 underline" onClick={() => setFromAi(false)}>{T('I edited it', 'আমি ঠিক করেছি')}</button></span>}
        <span className={`ml-auto tabular-nums ${over ? 'font-bold text-red-700' : 'text-slate-500'}`}>{text.length}/{props.limit}</span>
        <button className="btn" disabled={props.disabled || over || !text.trim()}>{T('Send', 'পাঠান')}</button>
      </div>
    </div>
  );
}

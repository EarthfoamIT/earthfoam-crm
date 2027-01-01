import React, { useEffect, useRef } from 'react';
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  RemoveFormatting,
  Palette,
} from 'lucide-react';
import { colors } from '@/theme/tokens';
import { sanitizeHtml } from '@/lib/sanitizeHtml';

interface MergeTag {
  label: string;
  token: string;
}

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: number;
  mergeTags?: MergeTag[];
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder = 'Write here...',
  minHeight = 140,
  mergeTags,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string | null>(null);

  const emitChange = () => {
    if (!editorRef.current) return;
    const clean = sanitizeHtml(editorRef.current.innerHTML);
    lastEmittedRef.current = clean;
    onChange(clean);
  };

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const safe = sanitizeHtml(value || '');
    if (lastEmittedRef.current === safe) return;
    lastEmittedRef.current = safe;
    if (el.innerHTML !== safe) {
      el.innerHTML = safe;
    }
  }, [value]);

  const exec = (cmd: string, arg?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, arg);
    emitChange();
  };

  const insertLink = () => {
    const raw = window.prompt('Enter URL (https://...)');
    if (!raw) return;
    const trimmed = raw.trim();
    if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) return;
    exec('createLink', trimmed);
  };

  const insertToken = (token: string) => {
    editorRef.current?.focus();
    document.execCommand('insertText', false, token);
    emitChange();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    if (html) {
      const clean = sanitizeHtml(html);
      document.execCommand('insertHTML', false, clean);
    } else {
      const text = e.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, text);
    }
    emitChange();
  };

  return (
    <div className="rounded-xl border border-border bg-white overflow-hidden focus-within:border-brand">
      {/* Toolbar */}
      <div className="px-2 py-1.5 bg-surface-muted border-b border-border-subtle flex items-center gap-1 flex-wrap">
        <button
          type="button"
          onClick={() => exec('bold')}
          className="p-1.5 rounded hover:bg-white text-body hover:text-ink"
          title="Bold"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('italic')}
          className="p-1.5 rounded hover:bg-white text-body hover:text-ink"
          title="Italic"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('underline')}
          className="p-1.5 rounded hover:bg-white text-body hover:text-ink"
          title="Underline"
        >
          <Underline className="w-3.5 h-3.5" />
        </button>
        <span className="h-4 w-px bg-border mx-0.5" />
        <button
          type="button"
          onClick={() => exec('insertUnorderedList')}
          className="p-1.5 rounded hover:bg-white text-body hover:text-ink"
          title="Bullet List"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('insertOrderedList')}
          className="p-1.5 rounded hover:bg-white text-body hover:text-ink"
          title="Numbered List"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>
        <span className="h-4 w-px bg-border mx-0.5" />
        <button
          type="button"
          onClick={insertLink}
          className="p-1.5 rounded hover:bg-white text-body hover:text-ink"
          title="Insert Link"
        >
          <Link2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('foreColor', colors.tonalBrandSolid)}
          className="p-1.5 rounded hover:bg-white text-brand-text"
          title="Earthfoam Brand Color"
        >
          <Palette className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('removeFormat')}
          className="p-1.5 rounded hover:bg-white text-body hover:text-ink"
          title="Clear Formatting"
        >
          <RemoveFormatting className="w-3.5 h-3.5" />
        </button>

        {mergeTags && mergeTags.length > 0 ? (
          <>
            <span className="h-4 w-px bg-border mx-1" />
            <span className="text-[10px] font-bold text-muted mr-1">Insert:</span>
            {mergeTags.map((t) => (
              <button
                key={t.token}
                type="button"
                onClick={() => insertToken(t.token)}
                className="px-2 py-0.5 rounded-full bg-brand-bg text-brand-text text-[10px] font-bold hover:bg-brand-solid hover:text-white transition-colors"
              >
                + {t.label}
              </button>
            ))}
          </>
        ) : null}
      </div>

      {/* Visual Editable Area */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={emitChange}
        onPaste={handlePaste}
        data-placeholder={placeholder}
        style={{ minHeight }}
        className="p-3 text-xs text-body leading-relaxed focus:outline-none [&_a]:text-brand-text [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
      />
    </div>
  );
};

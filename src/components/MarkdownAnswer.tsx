import React from 'react';

interface MarkdownAnswerProps {
  text: string;
  activeCitation: number | null;
  maxCitation: number;
  onSelectCitation: (rank: number) => void;
}

function renderInlineSegments(
  line: string,
  activeCitation: number | null,
  maxCitation: number,
  onSelectCitation: (rank: number) => void,
  keyPrefix: string
): React.ReactNode[] {
  // Split on inline code, bold, and citation markers like [1] or [1, 2]
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\[\d+(?:\s*,\s*\d+)*\])/g;
  const parts = line.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={`${keyPrefix}-code-${idx}`}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[13px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={`${keyPrefix}-bold-${idx}`} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('[') && part.endsWith(']')) {
      const nums = part
        .slice(1, -1)
        .split(',')
        .map((n) => parseInt(n.trim(), 10))
        .filter((n) => !Number.isNaN(n) && n >= 1 && n <= maxCitation);

      if (nums.length > 0) {
        return (
          <span key={`${keyPrefix}-cites-${idx}`} className="inline-flex items-center gap-0.5 mx-0.5 align-baseline">
            {nums.map((num, cIdx) => {
              const isActive = activeCitation === num;
              return (
                <button
                  key={`${keyPrefix}-cite-${idx}-${cIdx}`}
                  type="button"
                  onClick={() => onSelectCitation(num)}
                  title={`Inspect source passage ${num}`}
                  className={`inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-mono tabular-nums font-medium rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  [{num}]
                </button>
              );
            })}
          </span>
        );
      }
    }

    return <React.Fragment key={`${keyPrefix}-txt-${idx}`}>{part}</React.Fragment>;
  });
}

export const MarkdownAnswer: React.FC<MarkdownAnswerProps> = ({
  text,
  activeCitation,
  maxCitation,
  onSelectCitation,
}) => {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: { ordered: boolean; content: string; indexLabel?: string }[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const flushList = (keySuffix: number) => {
    if (!listType || listItems.length === 0) return;
    if (listType === 'ul') {
      blocks.push(
        <ul key={`ul-${keySuffix}`} className="list-disc pl-5 space-y-1.5 text-[15px] leading-relaxed text-slate-700">
          {listItems.map((item, idx) => (
            <li key={`li-${keySuffix}-${idx}`}>
              {renderInlineSegments(item.content, activeCitation, maxCitation, onSelectCitation, `ul-${keySuffix}-${idx}`)}
            </li>
          ))}
        </ul>
      );
    } else {
      blocks.push(
        <ol key={`ol-${keySuffix}`} className="list-decimal pl-5 space-y-1.5 text-[15px] leading-relaxed text-slate-700">
          {listItems.map((item, idx) => (
            <li key={`oli-${keySuffix}-${idx}`}>
              {renderInlineSegments(item.content, activeCitation, maxCitation, onSelectCitation, `ol-${keySuffix}-${idx}`)}
            </li>
          ))}
        </ol>
      );
    }
    listItems = [];
    listType = null;
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();

    if (!line) {
      flushList(idx);
      return;
    }

    const bulletMatch = line.match(/^[-*]\s+(.*)$/);
    const orderedMatch = line.match(/^(\d+)\.\s+(.*)$/);
    const headingMatch = line.match(/^(#{1,3})\s+(.*)$/);

    if (headingMatch) {
      flushList(idx);
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      blocks.push(
        <h4
          key={`h-${idx}`}
          className={`font-semibold text-slate-900 ${
            level === 1 ? 'text-base mt-3' : 'text-[15px] mt-2.5'
          }`}
        >
          {renderInlineSegments(headingText, activeCitation, maxCitation, onSelectCitation, `h-${idx}`)}
        </h4>
      );
      return;
    }

    if (bulletMatch) {
      if (listType === 'ol') flushList(idx);
      listType = 'ul';
      listItems.push({ ordered: false, content: bulletMatch[1] });
      return;
    }

    if (orderedMatch) {
      if (listType === 'ul') flushList(idx);
      listType = 'ol';
      listItems.push({ ordered: true, content: orderedMatch[2], indexLabel: orderedMatch[1] });
      return;
    }

    flushList(idx);
    blocks.push(
      <p key={`p-${idx}`} className="text-[15px] leading-[1.65] text-slate-700">
        {renderInlineSegments(line, activeCitation, maxCitation, onSelectCitation, `p-${idx}`)}
      </p>
    );
  });

  flushList(lines.length + 1);

  return <div className="space-y-2.5">{blocks}</div>;
};

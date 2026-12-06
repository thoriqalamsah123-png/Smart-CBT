import React from 'react';
import katex from 'katex';

interface MathRendererProps {
  formula: string;
  block?: boolean;
  className?: string;
}

export function MathRenderer({ formula, block = false, className = '' }: MathRendererProps) {
  if (!formula.trim()) return null;

  const html = React.useMemo(() => {
    try {
      return katex.renderToString(formula, {
        displayMode: block,
        throwOnError: false,
        strict: false,
        trust: false,
      });
    } catch {
      return '';
    }
  }, [formula, block]);

  if (!html) {
    return <code className="font-mono text-sm">{formula}</code>;
  }

  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/**
 * Safely renders mixed prose containing inline $...$ or block $$...$$ LaTeX
 * by splitting into text nodes and KaTeX spans without passing raw user HTML.
 */
export function RichQuestionText({ text, className = '' }: { text?: string; className?: string }) {
  if (!text) return null;

  const parts = text.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);

  return (
    <div className={`whitespace-pre-wrap leading-relaxed ${className}`}>
      {parts.map((part, idx) => {
        if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
          return (
            <div key={idx} className="my-2 overflow-x-auto">
              <MathRenderer formula={part.slice(2, -2)} block />
            </div>
          );
        }
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          return <MathRenderer key={idx} formula={part.slice(1, -1)} />;
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </div>
  );
}

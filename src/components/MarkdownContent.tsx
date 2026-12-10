import React from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

interface MarkdownContentProps {
  content: string;
}

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

/**
 * Remark plugin that repairs CommonMark bold (**...**) sequences left unparsed
 * in Korean text when punctuation precedes closing ** and a Korean particle follows
 * immediately (e.g., **'비지정(De facto) MM'**의).
 * Operates strictly on `text` nodes, so code blocks, inline code, and LaTeX math are untouched.
 */
function remarkKoreanStrong() {
  const boldPattern = /\*\*([^\n*](?:[^\n]*?[^\n*])?)\*\*/g;

  const transformNode = (node: MdastNode): void => {
    if (!node.children || node.children.length === 0) return;
    if (node.type === 'code' || node.type === 'inlineCode' || node.type === 'math' || node.type === 'inlineMath') {
      return;
    }

    const nextChildren: MdastNode[] = [];
    for (const child of node.children) {
      if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('**')) {
        let lastIndex = 0;
        let matched = false;
        boldPattern.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = boldPattern.exec(child.value)) !== null) {
          matched = true;
          if (match.index > lastIndex) {
            nextChildren.push({
              type: 'text',
              value: child.value.slice(lastIndex, match.index),
            });
          }
          nextChildren.push({
            type: 'strong',
            children: [{ type: 'text', value: match[1] }],
          });
          lastIndex = match.index + match[0].length;
        }

        if (matched) {
          if (lastIndex < child.value.length) {
            nextChildren.push({
              type: 'text',
              value: child.value.slice(lastIndex),
            });
          }
          continue;
        }
      }

      transformNode(child);
      nextChildren.push(child);
    }

    node.children = nextChildren;
  };

  return (tree: MdastNode) => {
    transformNode(tree);
  };
}

export const MarkdownContent: React.FC<MarkdownContentProps> = ({ content }) => {
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkMath, remarkKoreanStrong]}
        rehypePlugins={[rehypeKatex]}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

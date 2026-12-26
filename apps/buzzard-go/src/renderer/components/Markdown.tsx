import React, { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";

export const CopyButton: React.FC<{ text: () => string; label?: string }> = ({ text, label = "Copy" }) => {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text());
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return <button type="button" className="icon" onClick={() => void copy()} aria-label={done ? "Copied" : label} title={done ? "Copied" : label}>{done ? <Check size={14} /> : <Copy size={14} />}</button>;
};

const Code: React.FC<React.HTMLAttributes<HTMLPreElement>> = ({ children }) => {
  const box = useRef<HTMLPreElement>(null);
  const name = React.isValidElement<{ className?: string }>(children) ? /language-(\w+)/.exec(children.props.className ?? "")?.[1] : undefined;
  return (
    <figure className="code">
      <figcaption>{name ?? "text"}<CopyButton text={() => box.current?.textContent ?? ""} label="Copy the code" /></figcaption>
      <pre ref={box} tabIndex={0}>{children}</pre>
    </figure>
  );
};

/** Formatted text from a model. HTML in it is not used, images are not loaded, and links are shown but never opened. */
export const Markdown: React.FC<{ text: string }> = React.memo(({ text }) => (
  <div className="markdown">
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, { detect: false }]]} components={{
      a: ({ href, children }) => <span className="reference" title={href}>{children}</span>,
      img: ({ alt }) => <span className="soft">[image: {alt}]</span>,
      pre: ({ children }) => <Code>{children}</Code>,
    }}>{text}</ReactMarkdown>
  </div>
));

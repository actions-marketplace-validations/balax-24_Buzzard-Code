import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Formatted text from a model. HTML in it is not used, images are not loaded, and links are shown but never opened. */
export const Markdown: React.FC<{ text: string }> = ({ text }) => (
  <div className="markdown">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
      a: ({ href, children }) => <span className="reference" title={href}>{children}</span>,
      img: ({ alt }) => <span className="soft">[image: {alt}]</span>,
    }}>{text}</ReactMarkdown>
  </div>
);

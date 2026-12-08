import Markdown from 'react-markdown';
import { isSafeExternalHref, linkifyBareUrls } from '../utils/caseHelpers.js';

function SafeLink({ href, children }) {
  if (!isSafeExternalHref(href)) {
    return <span>{children}</span>;
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function SafeMarkdown({ text }) {
  return (
    <div className="answer-markdown">
      <Markdown components={{ a: SafeLink }}>{linkifyBareUrls(text)}</Markdown>
    </div>
  );
}

export default SafeMarkdown;

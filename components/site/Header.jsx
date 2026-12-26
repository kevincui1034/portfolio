const LINKS = [
  ["Work", "#work"],
  ["About", "#about"],
  ["Contact", "#contact"],
];

/* The door from the icon, drawn in the current color. */
export const Door = ({ className }) => (
  <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <path d="M17 29V5h11v24" fill="none" stroke="currentColor" strokeWidth="2.4" />
    <path d="M14 4 3 1v30l11-3z" fill="currentColor" />
    <path d="M15 29h15" stroke="currentColor" strokeWidth="2.4" />
  </svg>
);

/* What a link carries when it leads out. Its own box, so the underline of the words stops before it. */
export const Arrow = () => (
  <span className="arrow" aria-hidden="true">
    ↗
  </span>
);

/* A small glass capsule at the top, the same over every level and below the film. */
const Header = () => (
  <header className="head" data-head>
    <a className="head-name" href="#top">
      <Door className="head-door" />
      Kevin Cui
    </a>
    <nav className="head-nav" aria-label="Main">
      <ul>
        {LINKS.map(([text, href]) => (
          <li key={href}>
            <a href={href}>{text}</a>
          </li>
        ))}
      </ul>
    </nav>
    <a className="pill pill-main head-mail" href="mailto:kevincui1034@gmail.com">
      Email
    </a>
  </header>
);

export default Header;

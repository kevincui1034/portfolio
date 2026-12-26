import film from "@/lib/film/site.json";

/* One icon per piece of gear, and the boss. On a 24 px grid, 1.5 px lines, in the current color. */
const ICONS = {
  spellbook: (
    <>
      <path d="M18.5 3.5h-12a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12zM4.5 18.5a2 2 0 0 1 2-2h12" />
      <path d="m11.7 6.8 2.1 3.2-2.1 3.2L9.6 10z" />
    </>
  ),
  gauntlets: (
    <>
      <path d="M7 15V6a2.5 2.5 0 0 1 2.5-2.5h3A2.5 2.5 0 0 1 15 6v5l1.3-1.5a1.6 1.6 0 0 1 2.5 2L16 15" />
      <path d="M6.5 15h10l1.5 5.5H5zM7 9.5h8M9.7 3.5v6M12.3 3.5v6" />
    </>
  ),
  sword: (
    <>
      <path d="m20.5 3.5-.6 3.1-9.15 9.15-2.5-2.5L17.4 4.1zM6 11l7 7M9.5 14.5l-4.3 4.3" />
      <circle cx="4.4" cy="19.6" r="1.1" />
    </>
  ),
  boots: <path d="M7 3.5h6.5v9l5 1.9a2.5 2.5 0 0 1 2 2.4v3.7H7zM7 7h6.5M7 17.5h13.4M13.5 12.5l-2.8 1.4" />,
  armor: (
    <>
      <path d="m8.5 3.5-4 2V10l2 1.5V19l5.5 1.5 5.5-1.5v-7.5l2-1.5V5.5l-4-2c-.5 2-1.8 3-3.5 3s-3-1-3.5-3z" />
      <path d="M12 6.5v14M6.5 12.5c1.8 1.2 3.9 1.2 5.5 0 1.6 1.2 3.7 1.2 5.5 0" />
    </>
  ),
  cloak: (
    <>
      <path d="M9 4.5c-1 4.5-3.5 9.5-4.5 16 2 0 3-1 4-1 1.3 0 2.2 1 3.5 1s2.2-1 3.5-1c1 0 2 1 4 1-1-6.5-3.5-11.5-4.5-16" />
      <path d="M9 4.5c.5 1 1.2 1.5 1.8 1.5M15 4.5c-.5 1-1.2 1.5-1.8 1.5M10.4 10l-1.3 6M13.6 10l1.3 6" />
      <circle cx="12" cy="6" r="1.2" />
    </>
  ),
  boss: (
    <>
      <path d="M7 9.5C8.3 7.9 10 7 12 7s3.7.9 5 2.5V13l-2.5 3v3L12 20.5 9.5 19v-3L7 13z" />
      <path d="M7.3 9.2C4.8 8.6 3.5 6.5 3.5 3.5c1.6 2 3.6 3.2 6 3.9M16.7 9.2c2.5-.6 3.8-2.7 3.8-5.7-1.6 2-3.6 3.2-6 3.9M9.3 12l1.7 1M14.7 12 13 13" />
    </>
  ),
};

const LABELS = {
  spellbook: "Spellbook",
  gauntlets: "Gauntlets",
  sword: "Sword",
  boots: "Boots",
  armor: "Armor",
  cloak: "Cloak",
  boss: "Boss",
};

export const GearIcon = ({ name }) => (
  <svg className="gear-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    {ICONS[name]}
  </svg>
);

/*
  The gear bar: what he has gained so far, and the way from level to level. One link per level after the first, with a
  line under them that fills as the film plays. lib/film/stage.js keeps it in step with the frame on screen.
*/
const Gear = ({ rank, name }) => (
  <nav className="gear" aria-label="Levels" data-gear>
    <button className="gear-toggle" type="button" aria-expanded="false" aria-controls="gear-bar" data-gear-toggle>
      <svg className="gear-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M3.5 19.5H8v-5h4.5v-5H17v-5h3.5" />
      </svg>
      <span className="vh">Levels</span>
    </button>
    <div className="gear-bar" id="gear-bar">
      <ol className="gear-row">
        {film.levels.slice(1).map(({ id, gear }) => {
          const piece = gear ?? "boss";
          return (
            <li key={id}>
              <a href={`#${id}`} title={LABELS[piece]} data-gear-link>
                <GearIcon name={piece} />
                <span className="vh">{LABELS[piece]}</span>
              </a>
            </li>
          );
        })}
      </ol>
      <div className="gear-line" aria-hidden="true" />
      <p className="gear-where" aria-hidden="true">
        <span className="count" data-gear-rank>
          {rank}
        </span>
        <span data-gear-name>{name}</span>
      </p>
    </div>
  </nav>
);

export default Gear;

"use client";

import Icon, { type IconName } from "@/components/ui/Icon";

/**
 * The admin panel's bottom bar.
 *
 * The panel is run one-handed from a phone in a bakery, so the handful of
 * things touched every day sit where the thumb already is instead of costing a
 * row of screen at the top all day. It's the same shape as the customer tab bar
 * on purpose — one thing to learn, not two — and the customer bar is hidden on
 * this route so there's only ever one.
 *
 * Everything used now and then lives behind "Más", which opens a LIST rather
 * than more pills: at this width five pills are unreadable, and a list has room
 * for the one-line description each section already has.
 */

export interface AdminNavGroup<S extends string> {
  key: string;
  label: string;
  icon: IconName;
  sections: { key: S; label: string }[];
}

/** The group that holds the overflow list. */
export const MORE_KEY = "mas";

export default function AdminBar<S extends string>({
  nav,
  section,
  activeGroup,
  moreOpen,
  badgeOf,
  titleOf,
  descOf,
  onPick,
  onToggleMore,
  onCloseMore,
}: {
  nav: AdminNavGroup<S>[];
  section: S;
  activeGroup: string;
  moreOpen: boolean;
  /** How many things in this group need you (orders to coordinate, Zelle to check). */
  badgeOf: (groupKey: string) => number;
  titleOf: (section: S) => string;
  descOf: (section: S) => string;
  onPick: (section: S) => void;
  onToggleMore: () => void;
  onCloseMore: () => void;
}) {
  const more = nav.find((g) => g.key === MORE_KEY)?.sections ?? [];

  return (
    <>
      {moreOpen && more.length > 0 && (
        <div className="admin-more" onClick={onCloseMore} role="presentation">
          <div
            className="nac-sheet"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Más secciones"
          >
            <div className="admin-more-grip" />
            {more.map((sec) => {
              const on = section === sec.key;
              return (
                <button
                  key={sec.key}
                  onClick={() => onPick(sec.key)}
                  className={`admin-more-item${on ? " is-on" : ""}`}
                  aria-current={on ? "page" : undefined}
                >
                  <span className="admin-more-title">{titleOf(sec.key)}</span>
                  <span className="admin-more-desc">{descOf(sec.key)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <nav className="admin-bar" aria-label="Secciones del panel">
        {nav.map((g) => {
          const isMore = g.key === MORE_KEY;
          // "Más" reads as active both while its sheet is open and while you're
          // inside one of the sections it holds — otherwise nothing on the bar
          // would be lit and you'd have no idea where you are.
          const on = isMore ? moreOpen || activeGroup === MORE_KEY : activeGroup === g.key && !moreOpen;
          const badge = badgeOf(g.key);
          return (
            <button
              key={g.key}
              // Ancla del recorrido de bienvenida (ver PanelTour). La barra de un
              // editor sólo tiene Catálogo y Anuncio, que también llevan su key.
              data-tour={g.key}
              onClick={() => (isMore ? onToggleMore() : onPick(g.sections[0].key))}
              className={`admin-bar-item${on ? " is-on" : ""}`}
              aria-current={on ? "page" : undefined}
              aria-expanded={isMore ? moreOpen : undefined}
            >
              <span className="admin-bar-glyph">
                <Icon name={g.icon} size={21} />
                {badge > 0 && (
                  <span className="admin-bar-dot" aria-label={`${badge} pendientes`}>
                    {badge > 9 ? "9+" : badge}
                  </span>
                )}
              </span>
              {g.label}
            </button>
          );
        })}
      </nav>
    </>
  );
}

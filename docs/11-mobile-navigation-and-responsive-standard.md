# 11. Mobile Navigation and the Responsive Standard

SupplyHub ships one mobile navigation system, used by every role. This page is the contract for it:
what a phone shows, where the chrome lives, how a bar answers the scroll, and what a change to any of
it has to prove before it is committed.

## Scope

-   Every role — marketplace buyer, buyer account, seller studio, courier desk, administrator — paints
    its phone bars from `src/components/mobile/mobile-chrome.tsx`. A role owns its destinations, its
    labels and the layout of its own row; it does not own a panel style of its own.
-   Desktop is untouched by this system. Each dock carries the decorations only below `lg`, and every
    role returns to the desktop bar or rail it already had.
-   Nothing here moves a route, a permission, a role check, or a business rule. A dock renders links; it
    never decides whether one may be shown. Where a role's tabs depend on a server-supplied role, that
    table stays where it is (`src/components/delivery/courier-tabs.ts` for the delivery surfaces).

## One chrome, five docks

| Dock          | Component                                        | Destinations come from                            |
| ------------- | ------------------------------------------------ | ------------------------------------------------- |
| `storefront`  | `src/components/storefront/bottom-nav-view.tsx`  | Home, studios, cart, account, plus the More sheet |
| `account`     | `src/components/account/account-nav.tsx`         | `bottomBar` entries in its own tab table          |
| `studio`      | `src/components/vendor/studio-bottom-nav.tsx`    | `studioMobileTabs` in `studio-tabs.ts`            |
| `courier`     | `src/components/delivery/courier-bottom-nav.tsx` | `courier-tabs.ts`, selected by the signed-in role |
| `admin`       | `src/components/admin/admin-bottom-nav.tsx`      | `/admin`, vendors, users, orders                  |

`data-mobile-dock` on each `nav` is the marker the responsive screenshots, the audits, and the tests use
to say which bar they are talking about. A bar that does not carry it is invisible to that tooling.

## The dock

`MobileDock` renders exactly two elements, and the split is load-bearing.

-   The `nav` is the pinned box: `fixed inset-x-3`, `bottom-[calc(0.75rem+env(safe-area-inset-bottom))]`,
    `z-40`, `lg:hidden`. It never carries a transform.
-   The `div` inside is the panel: `MOBILE_PANEL` plus `h-[4.5rem]`, `w-full`, `max-w-[30rem]`. All motion
    happens here.

A `fixed` element that carries a transform becomes the backdrop root of everything inside it, so a panel
that blurred while its `nav` was translated would frost the inside of an empty box instead of the page
behind it. Riding the scroll from the box would also stop the layer from being pinned at all. The rule is
therefore: the box stays still, the panel moves.

Shared pieces, so no role re-invents them:

-   `MOBILE_PANEL` — navy at 80%, 22px of corner, a hairline edge, one soft lift shadow, a restrained blur.
-   `MOBILE_PANEL_DESKTOP_RESET` — switches those decorations off at `lg`.
-   `MOBILE_TOP_INSET` — the air a floating top bar keeps from the screen edges, and its return to zero on
    desktop.
-   `MOBILE_PANEL_HIGHLIGHT` — the gradient and inner edge that make the panel read as glass.
-   `MobileDockTab`, `MOBILE_DOCK_CELL`, `DockGlyph`, `DockLabel` — one cell: an equal flex child, a 28×48
    pill behind the icon, a truncated caption, and an unread badge. The cell is well over 44px tall at
    every phone width, because the row stretches its children to the panel's full height.

## Ink, blur, and the room a dock reserves

The panel is painted navy, so the ink inside it is flipped once, in `src/app/globals.css`
(`.mobile-chrome-panel` below `64rem`), rather than in each control. Icons, captions, the search link, the
language switcher, and the cart bell keep the token classes they use everywhere else. `--surface` and
`--border` are deliberately not flipped: a search field and its result list are light surfaces sitting on
the bar, not holes cut into it. `--background` becomes the panel's own navy so a focus ring's offset does
not paint a pale halo across the glass.

Content clearance is one number for every role: below `64rem`, `.bottom-nav-clearance`,
`.account-bar-clearance`, `.studio-bottom-nav-clearance` and `.courier-bottom-nav-clearance` all reserve
`calc(5.25rem + env(safe-area-inset-bottom))` — the 4.5rem panel, its 0.75rem gap, and the device's home
indicator. On account routes the account bar replaces the marketplace bar, so
`html[data-account-view="1"]` cancels the storefront clearance instead of stacking a second one and
lifting the page twice.

## Where a phone stops being one

`lg` is the boundary — 64rem, Tailwind's default, deliberately un-overridden. Below it the dock exists; at
and above it `lg:hidden` removes it and each role's own desktop row resumes, which is why the desktop reset
is a separate constant rather than a pile of `lg:` prefixes at five call sites.

The script asks the same question the stylesheet answers, with `matchMedia("(width < 64rem)")`. Keep those
two in step; a bar that thinks it is on a tablet while the CSS still paints a dock is a bar that animates
somewhere nobody can see it.

## The scroll-aware tuck

`src/components/mobile/use-scroll-tuck.ts` answers one question for a dock: should the bar be tucked right
now? Every dock uses it, so all five answer the same way.

**The rule, as chosen:** the bar follows the direction you last moved. Scrolling deeper into the page
brings it back and it stays while you work down the list. Turning around and scrolling up gives the screen
to the content, and it stays gone until the direction reverses. At the top of a page the bar is always
there, whatever the way in. Scrolling up is how a person looks for something, so a bar that slides in while
they look is in the way of what they are looking at.

Constraints that make the rule cheap and honest:

-   One boolean out of the hook, so a dock re-renders only when the answer changes; React bails out on an
    identical value. Nothing per-scroll re-renders.
-   Reads are folded into one animation frame and a pending frame swallows the rest, so a 120Hz scroll
    never runs the arithmetic 120 times. The listeners are `{ passive: true }` and are removed on cleanup,
    along with the frame.
-   A move under 8px is jitter — rubber-band overscroll, a trackpad's last pixel, a key nudge — and flips
    nothing. The first 24px of a page always shows the bar.
-   Above `lg` the hook settles on "visible" and decides nothing, because the dock is not on screen.
-   With `prefers-reduced-motion: reduce` the effect returns before it subscribes: a bar that arrives by
    itself is the thing that preference asks not to happen. The CSS carries `motion-reduce:` guards for the
    same reason.
-   A page too short to scroll never reports a direction, so it keeps its bar without a special case.
-   Every layout the dock serves scrolls the document itself (`min-h-dvh` wrappers, no nested scroll box),
    which is why `window` is the thing to listen to. If a role ever puts its content in an inner scroll
    container, that container must be observed too, or the bar silently stops answering.

`tucked` is opt-in by type. `MobileDock` only emits transition and transform classes when a dock actually
passes the prop (`typeof tucked === "boolean"`), so a dock that does not ask the question renders markup
identical to the still bar. Tucking translates the panel by `calc(100% + 0.75rem + env(safe-area-inset-bottom))`
— its own height *plus* the gap it keeps off the bottom edge. `translate-y-full` alone leaves that gap of
navy sitting on screen.

A hidden bar must be harmless: `pointer-events: none` on the box so content behind it is clickable, and
`inert` so it leaves the tab order and the accessibility tree while it is away.

## When a bar is holding something open

Two docks keep an overlay of their own, and a bar that slides away underneath something it opened is a bug
that only shows on a phone:

-   `storefront` passes `tucked={tucked && !moreOpen}` — the More sheet stays attached to its bar.
-   `admin` passes `tucked={tucked && !open}` — same for the admin nav drawer, whose capsule slide and rise
    live inside the pinned box, exactly as the tuck does.

## Accessibility

-   Each dock is one `nav` landmark with `aria-label` from the role's own dictionary key; the active cell
    carries `aria-current="page"`.
-   Labels are captions, never colour alone; the selected state is pill, caption ink, and `aria-current`.
-   Hidden bars are `inert`; a tucked bar can never be tabbed into.
-   Nothing in the dock introduces horizontal overflow, and pinch-zoom stays enabled — the dock reserves
    space in the page, it does not scale with it.

## What a change must not touch

Destinations, labels, icons, badge counts, role gating, and the desktop rows. A mobile-navigation change
that alters any of them is a different piece of work and needs its own approval. Panel colours and radii
belong to `docs/03-visual-design-system.md`; the token flip belongs to `globals.css`.

## How it is tested

-   `tests/unit/dock-scroll-tuck.test.tsx` — the rule itself (every direction transition, the jitter band,
    the short page, the tablet width, reduced motion), then the same behaviour asserted on all five docks
    through their real components, overlay suppression for the storefront sheet and the admin drawer, the
    motion classes, the gap-clearing translate, untouched hrefs, and listener cleanup on unmount.
-   `tests/unit/mobile-chrome.test.tsx` — the chrome primitives: panel composition, the desktop reset, cell
    sizing, badges, and the opt-in contract that a dock which does not pass `tucked` gets no motion classes.
-   `tests/unit/admin-nav-floating.test.tsx`, `tests/unit/studio-bottom-nav.test.tsx` — per-role navigation.
-   `tests/e2e/responsive/` — Playwright audits at phone widths, including `data-mobile-dock` presence and
    the horizontal-overflow scan in `layout-audit.ts`.
-   jsdom has no `matchMedia`, so `tests/setup.ts` installs one query-aware stub (it parses
    `(width < …rem)` and honours `prefers-reduced-motion`). Tests that need a specific answer, such as a
    reduced-motion case, install a local stub for that one test rather than editing the global one.

## Checklist for changing this system

1.  Does every dock still render from `MobileDock`, with its `dockName`?
2.  Is the motion still on the panel, leaving the `nav` untransformed?
3.  Does a tucked bar clear its own height *and* the bottom gap, measured against `innerHeight` rather than
    inferred from the distance travelled?
4.  Are `pointer-events` and `inert` both off-screen states, and both restored on the visible one?
5.  Is the bar pinned while an overlay it owns is open?
6.  Does the desktop markup render byte-identical to before?
7.  Do `tests/unit/dock-scroll-tuck.test.tsx` and the responsive audits pass, and is the affected role's bar
    looked at in a phone-width preview before reporting?

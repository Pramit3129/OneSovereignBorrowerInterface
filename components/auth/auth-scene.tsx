import { BuyHouse, SweetHome } from "./auth-art";

/*
 * Two illustrations either side of the sign-in card, standing on one faint horizon level with the
 * card's bottom edge (auth-art.tsx): choosing a home and moving in.
 *
 * Kept quiet on purpose: they rise onto the horizon once, a little smoke drifts. Hover a house and
 * its lights come on; sign in and every window lights up, one after another. Shown only where
 * there's room beside the card (see .auth-illo in globals.css).
 */

export function AuthScene() {
  return (
    <div aria-hidden="true" className="auth-scene">
      <span className="auth-horizon" />
      <div className="auth-illo auth-illo-left">
        <div className="illo-rise" style={{ animationDelay: "520ms" }}>
          <div className="illo-stack">
            <div className="illo-swap" data-show>
              <BuyHouse className="illo illo-buy-house" />
            </div>
          </div>
        </div>
      </div>
      <div className="auth-illo auth-illo-right">
        <div className="illo-rise" style={{ animationDelay: "640ms" }}>
          <div className="illo-stack">
            <div className="illo-swap" data-show>
              <SweetHome className="illo illo-sweet-home" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import { motion } from "motion/react";
import Mascot from "@/components/Mascot";

/**
 * The wax seal that holds the letter shut.
 *
 * It's one seal drawn twice: two absolutely-stacked copies, each clipped to one
 * side of a jagged midline, so the "crack" is the boundary between them. While
 * the token is being checked the seal breathes; when it resolves the halves snap
 * apart and ride away along the same seam the letter opens on.
 */

const SIZE = 132;

/**
 * Complementary clip paths — together they draw one whole seal, and the boundary
 * between them IS the crack.
 *
 * They deliberately run far outside the element box (-70% / 170%): the seal's
 * drop shadow spreads well past its own bounds, and a clip that stopped at 0/100%
 * sliced that shadow into a visible dark square around the wax. Only the jagged
 * seam should ever cut anything.
 */
const CRACK_TOP =
  "polygon(-70% -70%, 170% -70%, 170% 47%, 87% 52%, 73% 46%, 60% 53%, 46% 47%, 33% 54%, 19% 47%, -70% 52%)";
const CRACK_BOTTOM =
  "polygon(-70% 52%, 19% 47%, 33% 54%, 46% 47%, 60% 53%, 73% 46%, 87% 52%, 170% 47%, 170% 170%, -70% 170%)";

/** The seal face itself: irregular wax blob, stamped with the medialuna. */
function SealFace() {
  return (
    <div className="invite-seal-face">
      <div className="invite-seal-stamp">
        <Mascot size={62} title="" />
      </div>
    </div>
  );
}

export default function WaxSeal({
  broken,
  reduced,
}: {
  /** Flips once the invitation has been read and the letter may open. */
  broken: boolean;
  reduced: boolean;
}) {
  if (reduced) return null;

  // The wax has to stay wax while it falls: it holds full colour through most of
  // the arc and only gives out at the end, instead of dissolving into the paper.
  const halfTransition = {
    default: { duration: 0.78, ease: [0.3, 0.75, 0.3, 1] as const },
    opacity: { duration: 0.78, times: [0, 0.62, 1], ease: "linear" as const },
  };

  return (
    <motion.div
      aria-hidden
      className="invite-seal-wrap"
      style={{ width: SIZE, height: SIZE }}
      animate={broken ? { scale: [1, 1.11, 1.02] } : { scale: [1, 1.035, 1] }}
      transition={
        broken
          ? { duration: 0.34, times: [0, 0.45, 1], ease: "easeOut" }
          : { duration: 2.8, repeat: Infinity, ease: "easeInOut" }
      }
    >
      <motion.div
        className="invite-seal-half"
        style={{ clipPath: CRACK_TOP }}
        animate={
          broken
            ? { y: -190, x: -40, rotate: -26, opacity: [1, 1, 0] }
            : { y: 0, x: 0, rotate: 0, opacity: 1 }
        }
        transition={halfTransition}
      >
        <SealFace />
      </motion.div>
      <motion.div
        className="invite-seal-half"
        style={{ clipPath: CRACK_BOTTOM }}
        animate={
          broken
            ? { y: 198, x: 34, rotate: 22, opacity: [1, 1, 0] }
            : { y: 0, x: 0, rotate: 0, opacity: 1 }
        }
        transition={halfTransition}
      >
        <SealFace />
      </motion.div>

      {/* The light that escapes the moment the wax gives way — a glint, not a
          flood: anything bigger just fogs the letter it is meant to reveal. */}
      <motion.div
        className="invite-seal-bloom"
        initial={{ opacity: 0, scale: 0.5 }}
        animate={broken ? { opacity: [0, 0.7, 0], scale: [0.5, 1.5, 1.85] } : { opacity: 0, scale: 0.5 }}
        transition={{ duration: 0.62, ease: "easeOut" }}
      />
    </motion.div>
  );
}

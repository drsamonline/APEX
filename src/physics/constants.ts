/** Shared capsule dimensions — the renderer and the worker must agree exactly. */
export const CAPSULE_HALF_HEIGHT = 0.6
export const CAPSULE_RADIUS = 0.4
/** Distance from the capsule centre down to the feet. */
export const CAPSULE_CENTRE_OFFSET = CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS
export const CAPSULE_TOTAL_HEIGHT = (CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS) * 2

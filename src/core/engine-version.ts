/**
 * Version of the colour engine. Recorded with every result it produces, so a
 * stored project can say which engine its picture came from.
 *
 * 6: stratify transparent analysis frames by visible pixel rank.
 * 5: recover valid samples when the original sampling grid misses transparency patterns.
 * 4: palette correspondence (transport between colour clusters) with a
 *    natural / palette intent, replacing the per-family rotation of 3.
 */
export const ENGINE_VERSION = 6;

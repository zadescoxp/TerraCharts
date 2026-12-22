/**
 * Panel registry entry point. Each panel module registers itself on import.
 * Add ONE line per panel module; keep lines sorted within each section to
 * keep merges between workstreams trivial.
 */

// charts
import "./chart";

// futures & perps
import "./basis";
import "./funding";
import "./open-interest";
import "./screener";

// options
import "./options-chain";
import "./options-flow";
import "./options-gex";
import "./options-oi";
import "./options-skew";
import "./options-smile";
import "./options-strategy";
import "./options-surface";
import "./options-term";

// market
import "./market-watch";

// practice
import "./algos";
import "./paper";

// tools
import "./welcome";

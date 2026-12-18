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

// market
import "./market-watch";

// tools
import "./welcome";

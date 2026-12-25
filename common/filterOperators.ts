export const CORE_FILTER_TYPES = [
  { key: "=", label: "=" },
  { key: "$eq", label: "=" },
  { key: "<>", label: "!=" },
  { key: "$ne", label: "!=" },
  { key: "$in", label: "in" },
  { key: "$nin", label: "not in" },
  { key: "not null", label: "is not null" },
  { key: "null", label: "is null" },
  { key: "$term_highlight", label: "contains" },
] as const;

export const FTS_FILTER_TYPES = [
  {
    key: "@@.to_tsquery",
    label: "search",
    subLabel:
      "(to_tsquery) normalizes each token into a lexeme using the specified or default configuration, and discards any tokens that are stop words according to the configuration",
  },
  {
    key: "@@.plainto_tsquery",
    label: "plain search",
    subLabel:
      "(plainto_tsquery) The text is parsed and normalized much as for to_tsvector, then the & (AND) tsquery operator is inserted between surviving words",
  },
  {
    key: "@@.phraseto_tsquery",
    label: "phrase search",
    subLabel:
      "(phraseto_tsquery) phraseto_tsquery behaves much like plainto_tsquery, except that it inserts the <-> (FOLLOWED BY) operator between surviving words instead of the & (AND) operator. Also, stop words are not simply discarded, but are accounted for by inserting <N> operators rather than <-> operators. This function is useful when searching for exact lexeme sequences, since the FOLLOWED BY operators check lexeme order not just the presence of all the lexemes",
  },
  {
    key: "@@.websearch_to_tsquery",
    label: "web search",
    subLabel:
      "(websearch_to_tsquery) Unlike plainto_tsquery and phraseto_tsquery, it also recognizes certain operators. Moreover, this function will never raise syntax errors, which makes it possible to use raw user-supplied input for search. The following syntax is supported",
  },
] as const;
const likeInfo =
  "Operators: '%' - match any sequence of characters; '_' - match any single character " as const;
export const TEXT_FILTER_TYPES = [
  {
    key: "$ilike",
    label: "ilike",
    subLabel: "Case-insensitive text search. " + likeInfo,
  },
  {
    key: "$like",
    label: "like",
    subLabel: "Case-sensitive text search. " + likeInfo,
  },
  { key: "$nilike", label: "not ilike" },
  { key: "$nlike", label: "not like" },
] as const;

export const NUMERIC_FILTER_TYPES = [
  { key: "$between", label: "between" },
  { key: ">", label: ">" },
  { key: ">=", label: ">=" },
  { key: "<", label: "<" },
  { key: "<=", label: "<=" },
  { key: "$gt", label: ">" },
  { key: "$gte", label: ">=" },
  { key: "$lt", label: "<" },
  { key: "$lte", label: "<=" },
] as const;

export const DATE_FILTER_TYPES = [
  { key: "$age", label: "age at start of day" },
  { key: "$ageNow", label: "age" },
  { key: "$duration", label: "duration" },
] as const;

export const GEO_FILTER_TYPES = [
  { key: "$ST_DWithin", label: "within" },
] as const;

export const getDetailedFilterOperators = () =>
  [
    ...CORE_FILTER_TYPES,
    ...DATE_FILTER_TYPES,
    ...FTS_FILTER_TYPES,
    ...GEO_FILTER_TYPES,
    ...NUMERIC_FILTER_TYPES,
    ...TEXT_FILTER_TYPES,
  ].map(({ key }) => key);

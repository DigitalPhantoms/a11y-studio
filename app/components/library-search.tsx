"use client";

import { useId } from "react";

type Option = { value: string; label: string };

export type LibraryFilter = {
  id: string;
  label: string;
  /** Text for the "no filter" option, e.g. "All languages". */
  allLabel: string;
  /** "all" means this filter is off. */
  value: string;
  onChange: (value: string) => void;
  options: Option[];
};

export type LibraryDateRange = {
  /** Group name read by screen readers, e.g. "Date saved". */
  label: string;
  /** Visible labels, so each date box lines up with the other controls. */
  fromLabel: string;
  toLabel: string;
  /** Dates as YYYY-MM-DD, or "" when not set. */
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
};

export type LibrarySort = {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
};

export default function LibrarySearch({
  noun,
  searchLabel,
  searchHint,
  query,
  onQueryChange,
  filters,
  dateRange,
  sort,
  resultCount,
  totalCount,
  onClear,
}: {
  /** Singular, e.g. "template" or "document". */
  noun: string;
  searchLabel: string;
  searchHint?: string;
  query: string;
  onQueryChange: (query: string) => void;
  filters: LibraryFilter[];
  dateRange?: LibraryDateRange;
  sort: LibrarySort;
  resultCount: number;
  totalCount: number;
  onClear: () => void;
}) {
  const baseId = useId();
  const hasDateRange = Boolean(dateRange && (dateRange.from || dateRange.to));
  const dateRangeInvalid = Boolean(
    dateRange?.from && dateRange.to && dateRange.from > dateRange.to,
  );
  const isFiltering =
    query.trim() !== "" ||
    filters.some((filter) => filter.value !== "all") ||
    hasDateRange;
  const plural = `${noun}${totalCount === 1 ? "" : "s"}`;

  return (
    <form
      aria-label={searchLabel}
      className="library-search"
      onSubmit={(event) => event.preventDefault()}
      role="search"
    >
      <div className="library-search-field">
        <label className="field-label" htmlFor={`${baseId}-search`}>
          {searchLabel}
        </label>
        <input
          aria-describedby={searchHint ? `${baseId}-hint` : undefined}
          autoComplete="off"
          className="text-input"
          id={`${baseId}-search`}
          onChange={(event) => onQueryChange(event.target.value)}
          type="search"
          value={query}
        />
        {searchHint && (
          <p className="field-hint" id={`${baseId}-hint`}>
            {searchHint}
          </p>
        )}
      </div>

      {filters.map((filter) => (
        <div className="library-search-control" key={filter.id}>
          <label className="field-label" htmlFor={`${baseId}-${filter.id}`}>
            {filter.label}
          </label>
          <select
            className="text-input"
            id={`${baseId}-${filter.id}`}
            onChange={(event) => filter.onChange(event.target.value)}
            value={filter.value}
          >
            <option value="all">{filter.allLabel}</option>
            {filter.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      ))}

      {dateRange && (
        <fieldset className="library-search-dates">
          <legend className="sr-only">{dateRange.label}</legend>
          <div className="library-search-dates-row">
            <div>
              <label className="field-label" htmlFor={`${baseId}-date-from`}>
                {dateRange.fromLabel}
              </label>
              <input
                aria-describedby={dateRangeInvalid ? `${baseId}-date-error` : undefined}
                aria-invalid={dateRangeInvalid || undefined}
                className="text-input"
                id={`${baseId}-date-from`}
                max={dateRange.to || undefined}
                onChange={(event) => dateRange.onFromChange(event.target.value)}
                type="date"
                value={dateRange.from}
              />
            </div>
            <div>
              <label className="field-label" htmlFor={`${baseId}-date-to`}>
                {dateRange.toLabel}
              </label>
              <input
                aria-describedby={dateRangeInvalid ? `${baseId}-date-error` : undefined}
                aria-invalid={dateRangeInvalid || undefined}
                className="text-input"
                id={`${baseId}-date-to`}
                min={dateRange.from || undefined}
                onChange={(event) => dateRange.onToChange(event.target.value)}
                type="date"
                value={dateRange.to}
              />
            </div>
          </div>
          {dateRangeInvalid && (
            <p className="field-hint" id={`${baseId}-date-error`} role="alert">
              The “From” date is after the “To” date, so nothing can match.
            </p>
          )}
        </fieldset>
      )}

      <div className="library-search-control">
        <label className="field-label" htmlFor={`${baseId}-sort`}>
          Sort by
        </label>
        <select
          className="text-input"
          id={`${baseId}-sort`}
          onChange={(event) => sort.onChange(event.target.value)}
          value={sort.value}
        >
          {sort.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="library-search-summary">
        <p className="library-search-status" role="status">
          {isFiltering
            ? `Showing ${resultCount} of ${totalCount} ${plural}.`
            : `${totalCount} ${plural}.`}
        </p>
        {isFiltering && (
          <button
            className="button button-secondary button-small"
            onClick={onClear}
            type="button"
          >
            Clear search and filters
          </button>
        )}
      </div>
    </form>
  );
}

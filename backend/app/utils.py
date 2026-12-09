import math
from typing import Any

import pandas as pd


def clean_float(value: Any) -> float | None:
    """Convert numeric values to JSON-safe Python floats, turning NaN/Inf into None."""
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
        num = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return num


def clean_int(value: Any) -> int | None:
    """Convert numeric values to JSON-safe Python ints, turning NaN/Inf into None."""
    num = clean_float(value)
    if num is None:
        return None
    return int(round(num))


def clean_str(value: Any) -> str | None:
    """Convert string/scalar values to stripped strings or None if null/empty."""
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except TypeError:
        pass
    text = str(value).strip()
    return text if text else None


def clean_bool(value: Any) -> bool:
    """Convert truthy values to native Python bool."""
    if value is None:
        return False
    try:
        if pd.isna(value):
            return False
    except TypeError:
        pass
    return bool(value)


def sanitize_dataframe_records(
    df: pd.DataFrame,
    int_cols: set[str] | None = None,
    str_cols: set[str] | None = None,
    bool_cols: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Serialize DataFrame rows into JSON-compliant dictionaries without NaN/Inf values."""
    int_cols = int_cols or set()
    str_cols = str_cols or set()
    bool_cols = bool_cols or set()

    records: list[dict[str, Any]] = []
    columns = list(df.columns)
    for row in df.itertuples(index=False, name=None):
        item: dict[str, Any] = {}
        for col, val in zip(columns, row):
            if col in str_cols:
                item[col] = clean_str(val)
            elif col in int_cols:
                item[col] = clean_int(val)
            elif col in bool_cols:
                item[col] = clean_bool(val)
            else:
                item[col] = clean_float(val)
        records.append(item)
    return records

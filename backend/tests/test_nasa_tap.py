from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from app.config import KOI_COLUMNS, PSCOMPPARS_COLUMNS
from app.services.nasa_tap import (
    build_koi_adql,
    build_pscomppars_adql,
    ensure_data_cached,
    fetch_tap_csv,
    load_koi_df,
    load_planets_df,
)

MOCK_PS_CSV = """pl_name,hostname,discoverymethod,disc_year,pl_orbper,pl_rade,pl_bmasse,pl_eqt,pl_insol,sy_dist,st_teff,st_rad,ra,dec
Kepler-452 b,Kepler-452,Transit,2015,384.843,1.63,,265,1.1,561.7,5757,1.11,296.0036,44.2776
HD 209458 b,HD 209458,Radial Velocity,1999,3.5247,15.5,220.0,1449,,47.5,6065,1.15,330.7949,18.8843
"""

MOCK_KOI_CSV = """kepoi_name,kepid,kepler_name,koi_disposition,koi_period,koi_duration,koi_depth,koi_prad,koi_teq,koi_insol,koi_model_snr,koi_steff,koi_srad
K00752.01,10797460,Kepler-227 b,CONFIRMED,9.488,2.957,615.8,2.26,793,93.59,35.8,5455,0.927
K00753.01,10811496,,FALSE POSITIVE,19.899,1.782,10829.0,14.6,638,,76.3,5853,0.868
K00755.01,10848459,,CANDIDATE,2.525,1.654,603.3,2.75,1406,926.16,40.9,6031,1.046
"""


def test_adql_queries_include_required_columns() -> None:
    ps_query = build_pscomppars_adql()
    for col in PSCOMPPARS_COLUMNS:
        assert col in ps_query
    assert "FROM pscomppars" in ps_query

    koi_query = build_koi_adql()
    for col in KOI_COLUMNS:
        assert col in koi_query
    assert "FROM cumulative" in koi_query
    assert "CONFIRMED" in koi_query
    assert "FALSE POSITIVE" in koi_query
    assert "CANDIDATE" in koi_query


def test_ensure_data_cached_mocked_tap_and_cache_reuse(tmp_path: Path) -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        query = request.url.params.get("query", "")
        calls.append(query)
        assert request.url.params.get("format") == "csv"
        if "FROM pscomppars" in query:
            return httpx.Response(200, text=MOCK_PS_CSV)
        if "FROM cumulative" in query:
            return httpx.Response(200, text=MOCK_KOI_CSV)
        return httpx.Response(400, text="Unexpected query")

    transport = httpx.MockTransport(handler)
    ps_path = tmp_path / "pscomppars.csv"
    koi_path = tmp_path / "koi_cumulative.csv"
    meta_path = tmp_path / "cache_meta.json"

    with httpx.Client(transport=transport) as client:
        meta = ensure_data_cached(
            force_refresh=False,
            client=client,
            pscomppars_path=ps_path,
            koi_path=koi_path,
            meta_path=meta_path,
        )

    assert len(calls) == 2
    assert meta["pscomppars_rows"] == 2
    assert meta["koi_rows"] == 3
    assert meta["cache_source"] == "nasa_tap_live"
    assert ps_path.exists()
    assert koi_path.exists()
    assert json.loads(meta_path.read_text(encoding="utf-8"))["pscomppars_rows"] == 2

    ps_df = load_planets_df(ps_path)
    assert len(ps_df) == 2
    assert ps_df.loc[0, "pl_name"] == "Kepler-452 b"

    koi_df = load_koi_df(koi_path)
    assert len(koi_df) == 3

    # Second call should reuse local cache without hitting network
    with httpx.Client(transport=transport) as client:
        meta_cached = ensure_data_cached(
            force_refresh=False,
            client=client,
            pscomppars_path=ps_path,
            koi_path=koi_path,
            meta_path=meta_path,
        )
    assert len(calls) == 2
    assert meta_cached["cache_source"] == "local_cache"


def test_fetch_tap_csv_rejects_xml_error() -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="<VOTABLE><INFO name='QUERY_STATUS' value='ERROR'/></VOTABLE>")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ValueError, match="XML/HTML"):
            fetch_tap_csv("SELECT pl_name FROM pscomppars", client=client)

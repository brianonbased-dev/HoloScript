"""What the public copy adds: no node address ships, denied sources are
refused, nothing is written to disk unless asked, and the reader answers
on this computer only."""
import hashlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reader as R

OK = {"OWN_TAPE_ETH_RPC": "http://127.0.0.1:1", "OWN_TAPE_BASE_RPC": "http://127.0.0.1:2"}


def test_both_node_addresses_are_required_and_none_ships():
    for missing in OK:
        urls, problem = R.node_addresses({k: v for k, v in OK.items() if k != missing})
        assert urls is None and missing in problem
    assert R.node_addresses(OK) == ({"ethereum": OK["OWN_TAPE_ETH_RPC"],
                                     "base": OK["OWN_TAPE_BASE_RPC"]}, None)
    assert not any("rpc_default" in cfg for cfg in R.CHAINS.values())


def test_denied_and_malformed_addresses_are_refused_without_echo():
    for bad in ("https://api.developer.coinbase.com/rpc/v1/base/KEY123",
                "https://OKX.com./KEY123", "https://x.kalshi.com/KEY123",
                "https://www.deribit.com/KEY123", "node.example/KEY123",
                "ftp://node.example/KEY123", "http://[KEY123"):
        urls, problem = R.node_addresses({**OK, "OWN_TAPE_BASE_RPC": bad})
        assert urls is None and "OWN_TAPE_BASE_RPC" in problem, bad
        assert "KEY123" not in problem
    # a lookalike host is not the denied one
    assert R.node_addresses({**OK, "OWN_TAPE_BASE_RPC": "https://notokx.com"})[1] is None


def test_main_stops_with_the_reason_when_no_node_is_given(monkeypatch, capsys):
    for k in OK:
        monkeypatch.delenv(k, raising=False)
    assert R.main() == 2
    assert "OWN_TAPE_ETH_RPC is not set" in capsys.readouterr().err


def test_nothing_is_written_unless_a_folder_is_given(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    state = R.State()
    R.append_row(None, {"t": 1})
    R.save_accrual(state, None)
    R.load_accrual(state, None)
    assert list(tmp_path.iterdir()) == []
    R.append_row(str(tmp_path), {"t": 1})
    assert [p.name for p in tmp_path.iterdir()] == ["rows-1970-01-01.jsonl"]


def test_main_listens_on_this_computer_only_by_default(monkeypatch):
    seen = []

    class Server:
        def __init__(self, addr, _handler): seen.append(addr)
        def serve_forever(self): pass

    class NoThread:
        def __init__(self, **_kw): pass
        def start(self): pass
    for k, v in OK.items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv("OWN_TAPE_HOST", raising=False)
    monkeypatch.delenv("OWN_TAPE_DATA_DIR", raising=False)
    monkeypatch.setattr(R, "ThreadingHTTPServer", Server)
    monkeypatch.setattr(R.threading, "Thread", NoThread)
    monkeypatch.setenv("PORT", "8123")
    R.main()
    monkeypatch.setenv("OWN_TAPE_HOST", "0.0.0.0")
    R.main()
    assert seen == [("127.0.0.1", 8123), ("0.0.0.0", 8123)]


LICENSE_SHA256 = "1378c44cd7f8eb851f0e3c82694168ebb17d470eb30b628ef6de02e6e17f7d34"
PORTED = ("reader.py", "variants.py", "test_reader.py", "test_pace.py",
          "test_variants.py", "Dockerfile")


def _text(name):
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), name),
              encoding="utf-8") as f:
        return f.read()


def test_the_apache_license_ships_whole():
    # read as text, so a checkout that changes line endings still matches
    assert hashlib.sha256(_text("LICENSE").encode()).hexdigest() == LICENSE_SHA256


def test_every_ported_file_says_where_it_came_from_and_what_changed():
    for name in PORTED:
        head = _text(name)[:700]
        assert "Copyright 2026 Brian's AI Ride Contributors" in head, name
        assert "Licensed under the Apache License, Version 2.0" in head, name
        assert "Ported from fifteen-minute-ride (Apache 2.0); changes made: " in head, name


def test_the_container_carries_the_license():
    assert any(l.startswith("COPY ") and " LICENSE " in l
               for l in _text("Dockerfile").splitlines())

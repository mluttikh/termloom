"""Personal data and secrets in what an AI assistant sends (sensitive.py): refused in a proposal, removed from
the usage log."""

from termloom.model.sensitive import found, mask

TOKEN = "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"  # split, so no scanner takes it for a real one


def test_what_is_found():
    assert found("Mail jan.devries@acme.example about it.") == ["an e-mail address"]
    assert found(f"use {TOKEN}") == ["an access token"]
    assert found("AKIA" + "IOSFODNN7EXAMPLE") == ["an access token"]
    assert found("key: sk-" + "ant-api03-abcdefghijklmnopqrstuvwxyz012345") == ["an access token"]
    assert found("password=hunter2 please") == ["a password"]
    assert found("-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----") == ["a private key"]
    assert found("id 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08") == ["what looks like a key"]
    assert found(f"jan@acme.example, {TOKEN}") == ["an access token", "an e-mail address"]


def test_what_a_vocabulary_says_is_left_alone():
    for text in ["A pallet is a flat transport structure that supports goods in a stable fashion.",
                 "twenty-foot-equivalent-unit-container-standard-size", "ISO 6346 container code CSQU3054383",
                 "See https://example.org/id/123e4567-e89b-12d3-a456-426614174000 and https://doi.org/10.1000/xyz123",
                 "uuid 123e4567-e89b-12d3-a456-426614174000", "acmeo:hasCarrier, skos:definition, @en", "",
                 "Tokens of a 24-hour limit", "The password policy of the warehouse"]:
        assert found(text) == [], text


def test_mask_replaces_only_what_it_finds():
    assert mask(f"Ask jan@acme.example, token {TOKEN}, for pallets") == "Ask [removed], token [removed], for pallets"
    assert mask("gross weight") == "gross weight"

from pathlib import Path

import pytest

from termloom.apps.scaffold import init_project
from termloom.changes.authoring import add_module_to_config, import_csv
from termloom.files.config import load_config

CSV = """id,module,label,definition,broader,synonyms,related,status,label@nl
vehicle,fleet,Vehicle,A machine that transports people or goods.,,conveyance,,approved,Voertuig
truck,fleet,Truck,A large motor vehicle for transporting goods.,Vehicle,lorry,driver,approved,Vrachtwagen
van,fleet,Van,A small motor vehicle for transporting goods.,vehicle,,,draft,Bestelbus
driver,fleet,Driver,A person who operates a vehicle.,,,,approved,Driver
"""


@pytest.fixture
def project_dir(tmp_path: Path) -> Path:
    init_project(tmp_path, title="Test Vocabulary", base_iri="https://example.org/test/", prefix="t",
                 repo="acme/test-vocab")
    cfg_path = tmp_path / "ontology.yaml"
    cfg_path.write_text(cfg_path.read_text().replace("languages: [en]", "languages: [en, nl]"))
    cfg = load_config(tmp_path)
    add_module_to_config(cfg, "fleet", "Fleet", "vocabulary", "@fleet-owner")
    csv_path = tmp_path / "glossary.csv"
    csv_path.write_text(CSV)
    import_csv(load_config(tmp_path), csv_path)
    return tmp_path


@pytest.fixture
def config(project_dir):
    return load_config(project_dir)

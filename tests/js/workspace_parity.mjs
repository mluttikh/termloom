// Reads {settings, snapshot, questions} (the editor's settings.json, snapshot.json and api/questions) as JSON
// on stdin and prints the problems and readiness the editor works out with them. Used by tests/test_engine.py.
import { checkProject } from "../../src/termloom/editor/checks.js";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { settings, snapshot, questions } = JSON.parse(input);
const { issues, readiness } = checkProject({ settings, files: snapshot.files, external: snapshot.external, questions, tests: snapshot.tests });
process.stdout.write(JSON.stringify({ issues, readiness }));

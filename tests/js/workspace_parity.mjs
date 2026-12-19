// Reads {settings, snapshot, questions} (the editor's settings.json, snapshot.json and api/questions) as JSON
// on stdin and prints the problems and readiness the editor works out with them. Used by tests/test_engine.py.
import { checkProject } from "../../src/termloom/editor/checks.js";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { settings, snapshot, questions } = JSON.parse(input);
// As the editor's projectChecks: the shape files apart, for the rules for terms.
const dirs = ((settings.shapes && settings.shapes.dirs) || []).map((d) => d + "/");
const files = {}, shapes = {};
for (const [p, text] of Object.entries(snapshot.files)) (dirs.some((d) => p.startsWith(d)) ? shapes : files)[p] = text;
const { issues, readiness } = checkProject({ settings, files, external: snapshot.external, questions, tests: snapshot.tests, shapes, data: snapshot.data });
process.stdout.write(JSON.stringify({ issues, readiness }));

import test from "node:test";
import assert from "node:assert/strict";
import {brotliDecompressSync} from "node:zlib";
import {localDocumentKind, LOCAL_HTML_MAX_BYTES, SAFARI_ARCHIVE_MAX_BYTES} from "./map-input.mjs";
import {readSafariArchive} from "./safari-archive.mjs";

// Python plistlib FMT_BINARY fixture. The outer document references a stylesheet
// and a raster file, and carries an unrelated, private subframe.
const fixture = Uint8Array.from(Buffer.from("YnBsaXN0MDDTAQIDBA0SXxAPV2ViTWFpblJlc291cmNlXxATV2ViU3ViZnJhbWVBcmNoaXZlc18QD1dlYlN1YnJlc291cmNlc9QFBgcICQoLDF8QD1dlYlJlc291cmNlRGF0YV8QE1dlYlJlc291cmNlTUlNRVR5cGVfEBtXZWJSZXNvdXJjZVRleHRFbmNvZGluZ05hbWVeV2ViUmVzb3VyY2VVUkxPEA88aDE+5rW35bK4PC9oMT5ZdGV4dC9odG1sVXV0Zi04XxAbaHR0cHM6Ly9tdXNldW0uZXhhbXBsZS9hcnQvoQ7RAQ/UBQYHCBAKCxFPEBJwcml2YXRlLW90aGVyLWJvZHlfEBtodHRwczovL211c2V1bS5leGFtcGxlL2Vsc2WiExfUBQYHCBQVCxZOaDF7Y29sb3I6IHJlZH1YdGV4dC9jc3NfECBodHRwczovL211c2V1bS5leGFtcGxlL2FydC9wLmNzc9QFBgcIGBkLGkxyYXN0ZXItYnl0ZXNZaW1hZ2UvcG5nXxAaaHR0cHM6Ly9waWNzLmV4YW1wbGUvYS5wbmcACAAPACEANwBJAFIAZAB6AJgApwC5AMMAyQDnAOkA7AD1AQoBKAErATQBQwFMAW8BeAGFAY8AAAAAAAACAQAAAAAAAAAbAAAAAAAAAAAAAAAAAAABrA==", "base64"));
const file = bytes => new Blob([bytes]);
const attrs = fields => ({
  getAttribute: key => fields[key] ?? null,
  setAttribute: (key, value) => { fields[key] = value; },
  hasAttribute: key => fields[key] !== undefined,
  closest: () => null
});

test("Safari main HTML, referenced CSS and raster come only from the archive", async () => {
  const {html, styles, prepareArchive} = await readSafariArchive(file(fixture));
  assert.equal(html, "<h1>海岸</h1>");
  assert.equal(styles, "");
  let style;
  const css = {...attrs({href:"p.css"}), replaceWith: node => { style = node; }};
  const fields = {src:"https://pics.example/a.png"};
  const unarchived = {src:"https://elsewhere.example/outside.jpg"};
  const images = [attrs(fields), attrs(unarchived)];
  const root = {
    ownerDocument:{createElement: name => ({name})},
    querySelector: () => null,
    querySelectorAll: selector => selector.startsWith("link[") ? [css] : selector === "img" ? images : []
  };
  prepareArchive(root);
  assert.deepEqual(style, {name:"style", textContent:"h1{color: red}"});
  assert.equal(fields.src, "data:image/png;base64," + Buffer.from("raster-bytes").toString("base64"));
  assert.equal(unarchived.src, "https://elsewhere.example/outside.jpg");
});

test("webarchive parser bounds object offsets, root references and data types", async () => {
  for (const edit of [
    b => { b[0] = 0x3c; },
    b => { b[b.length - 8] = 255; },
    b => { b[b.length - 9] = 255; },
    b => { b[b.length - 26] = 0; },
    b => { b[8] = 0xa3; },
    b => { const i = Buffer.from(b).indexOf("text/html"); b.set(Buffer.from("image/png"), i); }
  ]) {
    const invalid = fixture.slice();
    edit(invalid);
    await assert.rejects(readSafariArchive(file(invalid)), /Safari web archive could not be read|main document in this archive is not HTML/);
  }
  await assert.rejects(readSafariArchive(file(fixture.subarray(0, 24))), /could not be read/);
  await assert.rejects(readSafariArchive({size:SAFARI_ARCHIVE_MAX_BYTES+1}), /32 MiB/);
});

test("a large unused attachment can fit the archive while the main HTML still has its own limit", async () => {
  // Both plistlib fixtures contain an 8 MiB + 1 byte payload of zeros. The
  // first places it in a script attachment, the second in the main HTML.
  const unpack = b64 => new File([brotliDecompressSync(Buffer.from(b64, "base64"),
    {maxOutputLength:LOCAL_HTML_MAX_BYTES + 4096})], "test.webarchive");
  const attachment = unpack("y///P6CO1EhNc7uha953C/6LRNa8EYa6BeDTc02xtQrCsKAt4ARK9eRykI0hWKxW+bBo0I978bdl/SAYoVdRaG/HWZEiwY4qP0fc/KMYTpCUX6PolggFKh37sb3/XrTrIoqQzni/U2v9MGZShqnHeAOVvyQUzsL8Mv0+Cvd/LMenMgAQsEAKAD88EPfu/Tko7QLqsoAT+fHYOinhLssSzSDHOHB5uUZfdBAcQO+jMTB6dTX0o/D/P0r//xr6ibFUAHoAgGoDgqfaQ8Hw6owcDcaYYY4FltjjgideeOPj4evhB8QBoAOAU38=");
  assert.ok(attachment.size > LOCAL_HTML_MAX_BYTES);
  assert.equal(localDocumentKind(attachment), "archive");
  assert.equal((await readSafariArchive(attachment)).html, "<h1>Map</h1>");
  const hugeMain = unpack("y///P6COxDhGcYkNNx2du49aJMmLLNuiAAckW8EB6uRcr/h97fNA2gJOIOXIJechPb29SYyd5an81vpDmBib5y7POSvyS4RRw3vm5k8ZF1L5TmlLRGDYVVZF9++VD9H939SXTQABgcIcAPzwQD+3tw2zRiTEHY2QCY0k4vGXjMMGHLiULGYDzngeR4HDtt5l+riki8t20280jaUC6AEA1QaEovSPAqpooY0OuhhgL7gJguAJZCJAGQBmXg==");
  await assert.rejects(readSafariArchive(hugeMain), /main HTML document in this archive exceeds 8 MiB/);
  assert.throws(() => localDocumentKind({name:"large.webarchive", size:SAFARI_ARCHIVE_MAX_BYTES + 1,
    arrayBuffer(){ throw Error("unread"); }}), /32 MiB/);
});

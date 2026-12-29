import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeBoard } from "../lib/board.mjs";

test("import accepts original export shape and preserves everything", () => {
  const board = sanitizeBoard({
    app: "hackathon-hq",
    version: 1,
    hackathons: [{
      name: "Clay Hackathon III",
      organizer: "Lofi the Yeti",
      deadline: "2026-12-23T23:59:00.000Z",
      prize: "$10,000",
      url: "https://hackathon.lofitheyeti.com/",
      track: "Sui",
      projectName: "Sui Quickfire",
      status: "submitted",
      notes: "Demo done",
      coverUrl: "https://example.com/cover.jpg",
      checklist: [
        { label: "Read the rules, theme and judging criteria", done: true },
        { label: "Demo video recorded", done: true },
        { label: "Submitted before the deadline, confirmation saved", done: false },
      ],
    }, {
      name: "Future Jam",
      organizer: "RUN",
      deadline: "2027-01-11T21:00:00.000Z",
      prize: "$20,000",
      url: "https://example.com/jam",
      track: "Games",
      projectName: "",
      status: "won",
      notes: "",
      coverUrl: "",
      checklist: [{ label: "Working product built and tested", done: false }],
    }],
  });
  assert.equal(board.length, 2);
  assert.equal(board[0].status, "submitted");
  assert.equal(board[0].projectName, "Sui Quickfire");
  assert.equal(board[0].coverImageUrl, "https://example.com/cover.jpg");
  assert.deepEqual(board[0].checklist.map((c) => c.done), [true, true, false]);
  assert.equal(board[1].status, "won");
});

test("legacy done status imports as closed and fields are preserved", () => {
  const [entry] = sanitizeBoard([{
    name: "X", deadline: "2027-02-01T12:00:00Z", status: "done",
    projectName: "P", track: "AI", coverUrl: "https://e.com/c.png",
    checklist: [{ label: "A", done: true }],
  }]);
  assert.equal(entry.status, "closed");
  assert.equal(entry.projectName, "P");
  assert.equal(entry.track, "AI");
  assert.equal(entry.coverUrl, "https://e.com/c.png");
  assert.equal(entry.checklist[0].done, true);
});

test("foreign files are rejected", () => {
  assert.equal(sanitizeBoard({ nope: true }), null);
  assert.equal(sanitizeBoard("text"), null);
});

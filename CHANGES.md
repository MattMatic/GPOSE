Changes
-------
# 2026-12-05
+ Apply Mined Rules: new mode "Fill missing components only" - writes the value Replace would write, but only into dx/dy/ax components that are unset or 0, keeping existing values; reports the words where a kept value differs from the rules, with a "Conflict words to Pattern List" button
+ "Save GPOSE Changes for Pattern List" - saves only the Pattern List words, including those with no delta, so "Load GPOSE Changes" resets exactly those words (untick Append New Words / No Delta only)

# 2026-12-04
+ "Save ZIP" now checks for Duplicate Glyph Sequences with different deltas first, lists them, and asks before saving; Cancel can put the words in the Pattern List (gpos-miner stops on the same check)

# 2026-11-01
+ Added console/consistency.js (ConsistencyCheck, js/consistency-check.js) - flags marks and base advances that differ from the same glyph in the same context across the list, edited or not, and reports rule candidates
+ Added js/placement-core.js (PlacementCore) - helpers shared by the Placement panel and the consistency check

# 2026-10-26
+ Bulk Apply: new "Pattern List" checkbox beside "Force changes" - untick it to apply the changes without modifying the Pattern List

# 2026-10-23
+ JSON Editor: new "Test" button - evaluates the selected list under the edited JSON without changing anything, counts the words that move into / out of each bin, copies them to the clipboard, or replaces the Pattern List with them
+ Added the "Proximity" panel - find words where two glyphs' outlines are closer or further than a gap you set (nearest distance and the X / Y offset between the nearest points), then Replace / Add / Subtract the Pattern List
+ Added js/glyph-query.js (GlyphQuery) and the console/ snippets built on it (nukta division, kasra check, outline distance)

# 2026-10-20
+ Added the "Placement" panel - plots one glyph's dy/dx/ax (or absolute / base-relative dy) across the active list, grouped by context, to spot outliers; select bubbles to replace/add/subtract on the Pattern List or to generate a Bulk Apply pattern

# 2026-10-13
+ Hold Shift when clicking "Paste from Clipboard", "Find Zero-Delta Words" or "Save to Pattern List" to remove those words from the Pattern List (Ctrl still merges)

# 2026-09-07
- Fixed Apply Mined Rules dropping the automatic base-to-mark correction HarfBuzz applies at render time
- Fixed Apply Mined Rules mismatching glyphs that should be ignored (ZWNJ etc.) during matching
+ Added a progress bar (with Abort) to "Find Zero-Delta Words" and "Apply to Pattern List"
- Fixed "Paste from Clipboard" being very slow on large word lists
* ZIP export no longer includes a pointless advance value on each word's last glyph

# 2026-09-06
+ Added "Apply Mined Rules" - load a GPOS Pattern Miner rules file and apply it straight to the Pattern List
+ Added "Download for GPOS Pattern Miner" to the Pattern List menu
* Moved "Find Zero-Delta Words" into the Bulk Apply dialog; now searches whichever Source List is selected
- Fixed "←" (RTL) patterns not matching, due to a corrupted character in the pattern parser

# 2026-09-04
+ Added "g" prefix to delta patterns - filter marks by how far they sit from their base's bounding box

# 2026-09-03
+ Added "@" and "b" prefixes to delta patterns - match absolute position, or position relative to a mark's base

# 2026-09-01
+ Added "!" (NOT) and range filters to delta pattern matching

# 2026-08-31
- Fixed quality stats not refreshing after rejecting a Bulk Apply change
+ Added "Force changes" checkbox to Bulk Apply
- Fixed Bulk Apply resolving the wrong source word's delta

# 2026-08-20
+ Added duplicate glyph sequence finder for the Pattern List
- Fixed Pattern List losing its order when populated or navigated

# 2026-08-13
- Fixed a crash on glyphs with an empty outline
- Sped up collision detection

# 2026-03-12
+ Before/After display

# 2026-03-11
+ Drop down choice of adjustments is now sorted
+ Keyboard shortcuts for "Bulk Apply" (Alt-B), "Find" (Alt-F), and "Apply" (Alt-A)

# 2026-03-05
- Fixed performance of adding words
- Fixed stats update
* Changed to 1-based index
+ Added "Download" of selected list
+ Added touch double tap for loading files (iPad etc)
+ Added drag-drop/right-click/double-tap on the plain word rendering - lets you load an alternative font for viewing

# 2026-02-26
- Fixed typo bug with the 'bar' option in the JSON file (e.g. for Bengali)
- Fixed 'bar' logic


# 2026-02-24
+ Added the yellow "island" circle next to the `ax` field
+ Sifted real KERNING from MAYBE by taking account of the x and y separation of bounding boxes
+ Added hex Unicode values for the word

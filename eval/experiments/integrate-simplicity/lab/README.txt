Working scripts behind final.mjs (development split only). Not part of the deliverable.
core.mjs / kit.mjs / abl.mjs   a switchable re-implementation of the combined pipeline and measurement helpers
exp*.mjs                       the experiments, in the order they were run (see PIPELINE.md, "What was tried")
check.mjs                      final.mjs against core.mjs, int8 assets, label-free null statistics
tau.mjs, prior.mjs, refit.mjs  threshold choice on final.mjs itself
persona.mjs, labels.mjs        per-persona effects, sample debug labels, cost statistics
Some early exp scripts print numbers for configurations that were later simplified away.

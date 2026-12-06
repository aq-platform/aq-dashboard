# Creator-defined decision buttons — mock UI evidence (task 29038a7b)

Screenshots from `tests/decision-choices.spec.ts` on the labelled `?scenario=question-choices` fixtures (mock harness, **not** a live server), captured with `CHOICES_EVIDENCE_DIR`. The contract they exercise is PROPOSED: [contracts/proposed/question-options.md](../../../contracts/proposed/question-options.md), pending aq-server task 562a70cc.

| File | Shows |
| --- | --- |
| `decisions-choices-{desktop-1440,phone-390}.png` | Decisions question page: Restore branch / Publish on a new branch / Drop change as buttons, in the creator's order |
| `decisions-confirmed-*.png` | After one click on the middle choice: "Your choice: Publish on a new branch", "Confirmed by AQ · choice ID publish_new_branch" |
| `results-choices-*.png` | Exact Results revision with the linked question's buttons beside the comments pane |
| `results-confirmed-*.png` | The same revision after choosing; comments remain available |
| `results-legacy-*.png` | A linked legacy question answered with free text |

Not covered here: a live AQ server and the installed dashboard bundle. The server does not yet serve choices, `selected_option_id`, `result` or the `questions.result_link` filter, so the end-to-end check through the normal owner entry points is still outstanding.

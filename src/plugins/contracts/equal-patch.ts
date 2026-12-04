// @ts-check
// module: the reviewer's approval at an equal patch, of the code host contract, version 4.3 (A11-482) -- what `readEqualPatchApproval` answers
//
// A TYPE FILE, beside `code-host.ts` (whose public surface is full): it imports nothing.

/**
 * The reviewer's APPROVED verdict that stands at an equal patch (contract 4.3): the commit it names (the one its body opens with, else the one GitHub attached it to), the review's address, and when it was submitted (epoch ms).
 */
export type EqualPatchApproval = Readonly<{ commit: string; review: string; at: number }>;

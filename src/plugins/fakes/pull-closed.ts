/** Whether the fake pull request `pull` was closed without merging: its `closedAt` is set. An absent `closedAt` and a null one both mean it was not. PURE. */
export const closedUnmerged = (pull: { closedAt?: string | null }): boolean => pull.closedAt !== undefined && pull.closedAt !== null;

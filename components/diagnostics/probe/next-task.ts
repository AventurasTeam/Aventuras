/** On Android a read holds its task, and nothing is drawn before that task ends. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

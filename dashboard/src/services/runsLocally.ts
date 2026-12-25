// The ML engine and the assistant are only on the visitor's machine when the dashboard is too.
// Calling localhost from the hosted demo makes Chrome ask for access to the visitor's local network.
export const runsLocally = ['localhost', '127.0.0.1'].includes(window.location.hostname);

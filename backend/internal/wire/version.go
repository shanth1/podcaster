package wire

// Protocol 4 keeps the output alive while the revoked host is replaced.
// Older workers would stop the live run after one minute without input.
const Protocol = 4

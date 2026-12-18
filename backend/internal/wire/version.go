package wire

// Protocol 3 requires independent screen audio. A worker that ignores
// screen_gain must not acknowledge the program mix as applied.
const Protocol = 3

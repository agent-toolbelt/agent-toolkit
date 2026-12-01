# shellcheck shell=bash
# Usage, after sourcing: env_without_session [<env option>...] <command> [<arg>...]
# Runs env without the session variables of the calling session. A nested claude CLI that inherits them joins the
# calling session instead of starting its own, and CLAUDE_EFFORT would carry the effort of the calling session into it.
env_without_session() {
  env -u CLAUDECODE -u CLAUDE_CODE_CHILD_SESSION -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_MESSAGING_SOCKET \
    -u CLAUDE_CODE_MESSAGING_TOKEN -u CLAUDE_CODE_SESSION_ATTENDED -u CLAUDE_CODE_SESSION_ID -u CLAUDE_EFFORT "$@"
}

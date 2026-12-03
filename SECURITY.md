# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.3.x | Yes |
| 0.2.x | No |
| 0.1.x | No |

The plugin refuses to load outside its declared `engines.dsh` range (`^0.2.3-alpha.2`). That range is a compatibility statement, not a security update channel.

## What this plugin does with your machine

dsh-pspilot executes PowerShell by design. Before installing it on a shared or sensitive machine, understand the boundary:

- **Arbitrary script execution.** A user attaching a `.ps1`, or an Agent calling `pspilot_run` / `pspilot_pty_exec`, causes real code to run with the permissions of the DSH Host process. The plugin does not sandbox beyond the session policy the Host applies.
- **Explicit attach only.** Nothing runs at startup. The plugin does not watch directories, inject into shells, hook the terminal, or modify the profile, execution policy, or PowerShell profile files.
- **Host inheritance.** Child processes inherit the Host environment. The PTY is opened through the Host terminal controller, not a private spawn path.
- **Local web routes.** Routes live under `/pspilot`. Loopback requests are accepted; other authorities require the Harness connection admission, and writes additionally require a same-origin request. Unauthenticated requests receive 401.
- **Memory only.** Runs, activity and PTY state are bounded in memory and never written to disk by this plugin. They are lost when the Host restarts.
- **Untrusted output.** Terminal and tool output can contain control characters, terminal escape sequences or markup. The client renders it as escaped text, not HTML. Do not copy it into a renderer that interprets HTML.
- **No credentials.** The plugin reads no tokens, cookies or secrets. It does not call the network.

## Known limitations with security impact

- The plugin has **no kill switch for a running task** (deliberate: avoiding an accidental SIGKILL). Stopping a runaway script requires stopping it from the terminal or restarting the Host.
- Child **stdin is closed** for attached runs; interactive scripts wait forever rather than prompting.
- The **Arrivals** view and per-chunk timing only cover output received while the panel page was connected.
- `pspilot_read` places **bounded output tails into model context**. A script that prints secrets will put them in the conversation.

## Reporting a vulnerability

Please do not open a public issue for a vulnerability. Use GitHub's private vulnerability reporting:

1. Go to the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Include the affected version, the Host/Dsh version, Windows and PowerShell versions, a minimal reproduction, and the impact you observed.

You can expect an acknowledgement within a few days. Please allow time for a fix before public disclosure; credit is given in the release notes unless you prefer otherwise.

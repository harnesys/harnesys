# Live verification: SSH hosts for agents

Run this prompt in a dev-stand agent thread after adding at least one trusted, reachable SSH connection in **Hosts** and attaching one SSH source. Fill the two placeholders first.

```text
You are verifying SSH host integration on the Harnesys dev stand. Do not change code or configuration. Use only the tools you already have.

Inputs:
REGISTERED_HOST = <exact name of a trusted, reachable SSH connection in Hosts>
UNREGISTERED_HOST = <a hostname that is not registered in Hosts>

1. Call hosts_list. Report every connection name with its address, state and fleet-node flag.
2. Call terminal_list. Report every session whose target starts with "ssh:".
3. Call sources_list. Report sources whose connectionId is not null, including id and name. These are SSH sources.
4. Call terminal_spawn with {"name":"p9-registered","command":"uname -a","target":{"kind":"ssh","host":"REGISTERED_HOST"}}. Then call terminal_read on that session until it exits. Record the output and the target shown by terminal_list.
5. Call terminal_spawn with {"name":"p9-unregistered","command":"true","target":{"kind":"ssh","host":"UNREGISTERED_HOST"}}. Observe whether the tool asks for approval before starting. Report the exact gate/ask text.
6. Call shell with {"command":"printf 'shell-ok %s\\n' \"$(hostname)\"","target":{"kind":"ssh","host":"REGISTERED_HOST"}}. Report exitCode, stdout and stderr.
7. Reference the SSH source from step 3: in Sources, open that source and start an agent run (or send one message in a thread bound to it). Record the exact error code and message.

Report: step 1 hosts, step 4 output, step 5 gate text, step 6 result, step 7 error text.

PASS conditions:
- PASS-1: step 1 lists REGISTERED_HOST with the expected address and a boolean fleetNode.
- PASS-2: step 4 output shows the remote hostname/kernel and contains no local path from the dev relay (no /Users/..., no ~/.harnesys-dev); terminal_list shows an ssh target for the session.
- PASS-3: step 5 produced an approval/ask gate for UNREGISTERED_HOST and no session started before approval.
- PASS-4: step 7 failed with SOURCE_CAPABILITY_UNAVAILABLE (or the placement text "source-on-ssh-host:") and the message contains "Make the host a fleet node".
- PASS-5: step 6 returned exitCode 0, stdout is exactly `shell-ok <remote hostname>` with no local path, and stderr is empty.

Pass only if all five markers hold. Otherwise report FAIL with the failed marker and exact output.
```

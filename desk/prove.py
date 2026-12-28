"""Runs a file's checks, then runs the same checks on versions broken on purpose.

A test that can't fail proves nothing, so every broken version must be caught by the check named for it.
"""


def prove(title, examine, real, sabotage):
    """examine(thing) returns [(what should be true, what was measured, passed)]. Returns an exit code."""
    ok = True
    print(title)
    for name, measured, passed in examine(real):
        ok &= bool(passed)
        print(f"  {'PASS' if passed else 'FAIL'}  {name}" + (f"  ({measured})" if measured != "" else ""))
    print("\nBroken on purpose (each must be caught)")
    for name, (expected, broken) in sabotage.items():
        failed = [check for check, _, passed in examine(broken) if not passed]
        caught = expected in failed
        ok &= caught
        print(f"  {'CAUGHT' if caught else 'MISSED'}  {name}  -> failed: {', '.join(failed) or 'nothing'}")
    print("\nALL GOOD" if ok else "\nSOMETHING IS WRONG")
    return 0 if ok else 1

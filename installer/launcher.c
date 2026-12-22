/* Beshy.app's program: runs Contents/Resources/beshy/start.sh. A real binary, so macOS can sign it and never asks for Rosetta. */
#include <libgen.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(int argc, char **argv) {
    char raw[PATH_MAX], real[PATH_MAX], script[PATH_MAX + 64];
    uint32_t n = sizeof raw;
    (void)argc; (void)argv;
    if (_NSGetExecutablePath(raw, &n) != 0 || !realpath(raw, real)) return 1;
    snprintf(script, sizeof script, "%s/../Resources/beshy/start.sh", dirname(real));
    char *resolved = realpath(script, NULL);
    if (!resolved) return 1;
    execl("/bin/sh", "sh", resolved, (char *)NULL);
    return 1;
}

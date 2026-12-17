/* ArtOffice Native Linux Launcher (compiled x86_64 ELF binary)
 * Starts the installed ArtOffice desktop suite cleanly from /opt/artoffice.
 */
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(int argc, char *argv[]) {
    const char *app_entry = "/opt/artoffice/apps/desktop/server/launch.js";
    char **exec_args = (char **)calloc((size_t)argc + 2, sizeof(char *));
    if (!exec_args) {
        fprintf(stderr, "ArtOffice: memory allocation failed\n");
        return 1;
    }
    exec_args[0] = "node";
    exec_args[1] = (char *)app_entry;
    for (int i = 1; i < argc; i++) {
        exec_args[i + 1] = argv[i];
    }
    exec_args[argc + 1] = NULL;
    execvp("node", exec_args);
    perror("ArtOffice: failed to launch Node.js runtime (ensure Node.js >= 20 is installed)");
    free(exec_args);
    return 127;
}

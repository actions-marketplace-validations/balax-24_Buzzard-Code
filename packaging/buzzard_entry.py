import multiprocessing
import os
import sys


def restore_library_search() -> None:
    """
    The packaged program makes Windows look for libraries in its own folder first, and programs it
    starts inherit that. The project's Python must load its own libraries instead.
    """
    if os.name == "nt" and getattr(sys, "frozen", False):
        import ctypes

        ctypes.windll.kernel32.SetDllDirectoryW(None)


if __name__ == "__main__":
    multiprocessing.freeze_support()
    restore_library_search()
    from cli.main import main
    main()

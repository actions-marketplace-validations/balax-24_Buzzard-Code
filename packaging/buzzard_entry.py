import sys
import multiprocessing

if __name__ == "__main__":
    multiprocessing.freeze_support()
    from cli.main import main
    main()

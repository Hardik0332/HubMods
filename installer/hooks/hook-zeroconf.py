# LGPL: users must be able to replace this package, so it is shipped as plain
# files in _internal/zeroconf and not packed into the program.
from PyInstaller.utils.hooks import collect_submodules

module_collection_mode = "py"
hiddenimports = collect_submodules("zeroconf")

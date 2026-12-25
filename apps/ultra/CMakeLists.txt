cmake_minimum_required(VERSION 3.24)
project(UltraNative LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_BUILD_RPATH_USE_ORIGIN TRUE)
add_subdirectory(core)
add_library(ultra_native SHARED src-tauri/native/backend.cpp)
option(ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL "Build the qualified local Live device adapter" OFF)
option(ULTRA_ALIVE_NATIVE_TEST "Enable local Alive native-instrument playback testing" OFF)
if(ULTRA_ALIVE_NATIVE_TEST)
 if(NOT ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL)
  message(FATAL_ERROR "Alive native-instrument playback testing requires the Live device adapter")
 endif()
 target_compile_definitions(ultra_native PRIVATE ULTRA_ALIVE_NATIVE_TEST)
endif()
if(ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL)
 if(NOT CMAKE_SYSTEM_NAME STREQUAL "Linux" OR NOT CMAKE_SYSTEM_PROCESSOR MATCHES "^(x86_64|AMD64)$")
  message(FATAL_ERROR "The qualified native Live device adapter requires Linux x86-64")
 endif()
 target_compile_definitions(ultra_native PRIVATE ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL)
 set(live_device_sources
  src-tauri/native/external_device/live_device.cpp
  src-tauri/native/external_device/external_device.cpp
  src-tauri/native/external_device/pe_image.cpp
  src-tauri/native/external_device/runtime_shim.c)
 target_sources(ultra_native PRIVATE ${live_device_sources})
endif()
find_package(Threads REQUIRED)
target_link_libraries(ultra_native PRIVATE ultra_core ${CMAKE_DL_LIBS} Threads::Threads)
if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
 # Keep Clockwork's Rust runtime and allocator private to the native library.
 target_link_options(ultra_native PRIVATE "LINKER:--exclude-libs,libclockwork_native.a")
endif()
if(ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL)
 add_executable(ultra-external-device-shim-test tests/external_device_shim_test.c)
 target_compile_definitions(ultra-external-device-shim-test PRIVATE ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL)
 target_link_libraries(ultra-external-device-shim-test PRIVATE Threads::Threads m)
 add_executable(ultra-live-device-bank-test tests/live_device_bank_test.cpp src-tauri/native/external_device/live_device.cpp)
 target_compile_definitions(ultra-live-device-bank-test PRIVATE ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL)
 target_link_libraries(ultra-live-device-bank-test PRIVATE Threads::Threads)
 add_executable(ultra-live-device-lifecycle-test tests/live_device_lifecycle_test.cpp src-tauri/native/external_device/live_device.cpp)
 target_compile_definitions(ultra-live-device-lifecycle-test PRIVATE ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL)
 target_link_libraries(ultra-live-device-lifecycle-test PRIVATE Threads::Threads)
 add_executable(ultra-live-device-backend-test tests/live_device_backend_test.cpp)
 target_link_libraries(ultra-live-device-backend-test PRIVATE ultra_native)
 add_executable(ultra-alive-analog-playback-test EXCLUDE_FROM_ALL
  tests/live_device_backend_test.cpp src-tauri/native/backend.cpp ${live_device_sources})
 target_compile_definitions(ultra-alive-analog-playback-test PRIVATE
  ULTRA_EXTERNAL_DEVICE_EXPERIMENTAL ULTRA_ALIVE_NATIVE_TEST)
 target_link_libraries(ultra-alive-analog-playback-test PRIVATE ultra_core ${CMAKE_DL_LIBS} Threads::Threads)
 add_executable(ultra-document-batch-native-test tests/document_batch_native_test.cpp)
 target_link_libraries(ultra-document-batch-native-test PRIVATE ultra_native)
 set(live_device_tests ultra-external-device-shim-test ultra-live-device-bank-test ultra-live-device-lifecycle-test ultra-live-device-backend-test ultra-alive-analog-playback-test ultra-document-batch-native-test)
else()
 add_executable(ultra-live-device-disabled-test tests/live_device_disabled_test.cpp)
 target_link_libraries(ultra-live-device-disabled-test PRIVATE ultra_native)
 set(live_device_tests ultra-live-device-disabled-test)
endif()
add_executable(ultra-document-batch-test tests/document_batch_test.cpp)
target_link_libraries(ultra-document-batch-test PRIVATE ultra_native)
list(APPEND live_device_tests ultra-document-batch-test)
foreach(test_target IN LISTS live_device_tests)
 if(MSVC)
  target_compile_options(${test_target} PRIVATE /UNDEBUG)
 else()
  target_compile_options(${test_target} PRIVATE -UNDEBUG)
 endif()
endforeach()
# Keep native artifacts in one location for single- and multi-config generators.
set_target_properties(ultra_native PROPERTIES
 WINDOWS_EXPORT_ALL_SYMBOLS ON
 RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}"
 LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}"
 ARCHIVE_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}")
foreach(config DEBUG RELEASE RELWITHDEBINFO MINSIZEREL)
 set_target_properties(ultra_native PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY_${config} "${CMAKE_BINARY_DIR}"
  LIBRARY_OUTPUT_DIRECTORY_${config} "${CMAKE_BINARY_DIR}"
  ARCHIVE_OUTPUT_DIRECTORY_${config} "${CMAKE_BINARY_DIR}")
endforeach()
if(APPLE)
 set_target_properties(ultra_native PROPERTIES
  INSTALL_NAME_DIR "@rpath" BUILD_WITH_INSTALL_NAME_DIR TRUE)
endif()
if(MSVC)
 # Tauri does not discover runtime dependencies of externally built /MD DLLs.
 # Stage the matching, redistributable release CRT from the selected toolset.
 set(CMAKE_INSTALL_SYSTEM_RUNTIME_LIBS_SKIP TRUE)
 include(InstallRequiredSystemLibraries)
 if(NOT CMAKE_INSTALL_SYSTEM_RUNTIME_LIBS)
  message(FATAL_ERROR "MSVC redistributable runtime libraries were not found")
 endif()
 file(WRITE "${CMAKE_BINARY_DIR}/windows-runtime-libraries.txt" "")
 foreach(runtime IN LISTS CMAKE_INSTALL_SYSTEM_RUNTIME_LIBS)
  get_filename_component(name "${runtime}" NAME)
  configure_file("${runtime}" "${CMAKE_BINARY_DIR}/${name}" COPYONLY)
  file(APPEND "${CMAKE_BINARY_DIR}/windows-runtime-libraries.txt" "${name}\n")
 endforeach()
 # Keep a tool path for checking actual imports rather than assuming the list.
 get_filename_component(compiler_dir "${CMAKE_CXX_COMPILER}" DIRECTORY)
 file(WRITE "${CMAKE_BINARY_DIR}/dumpbin-path.txt" "${compiler_dir}/dumpbin.exe")
endif()
add_executable(ultra-diagnostic src-tauri/native/diagnostic.cpp)
target_link_libraries(ultra-diagnostic PRIVATE ultra_native)
set_target_properties(ultra-diagnostic PROPERTIES BUILD_RPATH "$ORIGIN" INSTALL_RPATH "$ORIGIN")


# A real executable test on each native runner, including libc++/MSVC parsing.
add_executable(ultra-parser-test tests/portable_parser_test.cpp)
set_target_properties(ultra-parser-test PROPERTIES
 RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/$<0:>")
if(MSVC)
 target_compile_options(ultra-parser-test PRIVATE /UNDEBUG)
else()
 target_compile_options(ultra-parser-test PRIVATE -UNDEBUG)
endif()

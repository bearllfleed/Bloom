Pod::Spec.new do |spec|
  spec.name = 'BloomWater'
  spec.version = '1.0.0'
  spec.summary = 'Read-only dietary water bridge for Bloom'
  spec.homepage = 'https://expo.dev'
  spec.author = 'Bloom'
  spec.license = { :type => 'UNLICENSED' }
  spec.platform = :ios, '17.0'
  spec.source = { :git => '' }
  spec.static_framework = true
  spec.dependency 'ExpoModulesCore'
  spec.frameworks = 'HealthKit'
  spec.source_files = '*.swift'
  spec.swift_version = '5.9'
  spec.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20' }
end

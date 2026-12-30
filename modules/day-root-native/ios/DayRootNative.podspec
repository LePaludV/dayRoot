Pod::Spec.new do |s|
  s.name           = 'DayRootNative'
  s.version        = '0.4.0'
  s.summary        = 'Modules natifs Expo iOS pour 1SE Souverain (AVFoundation & Security-Scoped Bookmark)'
  s.homepage       = 'https://github.com/local/day-root'
  s.license        = { :type => 'MIT' }
  s.author         = '1SE Souverain'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'AVFoundation', 'CoreImage', 'CoreMedia', 'CoreVideo', 'CryptoKit', 'UIKit', 'Photos', 'UniformTypeIdentifiers'
  s.source_files   = '**/*.{h,m,mm,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end

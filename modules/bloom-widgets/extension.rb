require 'xcodeproj'

def bloom_widgets(dir, id, team)
  project = Xcodeproj::Project.open(Dir[File.join(dir, '*.xcodeproj')].first)
  app = project.targets.find { |t| t.symbol_type == :application }
  name = 'BloomWidgetsExtension'
  ext = project.targets.find { |t| t.name == name }
  unless ext
    ext = project.new_target(:app_extension, name, :ios, '17.0')
    app.add_dependency(ext)
    embed = app.new_copy_files_build_phase('Embed Bloom Widgets')
    embed.symbol_dst_subfolder_spec = :plug_ins
    embed.add_file_reference(ext.product_reference)
    app.build_phases.delete(embed)
    app.build_phases.insert(app.build_phases.index(app.resources_build_phase) + 1, embed)
  end
  group = project.main_group.find_subpath(name, true)
  sources = %w[ios/WidgetStore.swift widget/Widgets.swift].map { |f| "../modules/bloom-widgets/#{f}" }
  art = Dir[File.join(dir, '../assets/window-journal/{obj-*,icon-*,scene-today,scene-focus,pet-cat-paw,pet-cat-sleep}.webp')].sort
  (sources + art.map { |f| "../assets/window-journal/#{File.basename(f)}" }).each do |path|
    ref = group.files.find { |f| f.path == path } || group.new_file(path)
    phase = sources.include?(path) ? ext.source_build_phase : ext.resources_build_phase
    phase.add_file_reference(ref, true)
  end

  # 本地化资源（Localizable.strings VariantGroup）
  lprojs = %w[en zh-Hans zh-Hant]
  variant_group = group.children.find { |c| c.isa == 'PBXVariantGroup' && c.name == 'Localizable.strings' }
  variant_group ||= group.new_variant_group('Localizable.strings')
  lprojs.each do |lang|
    lproj_path = "../modules/bloom-widgets/widget/#{lang}.lproj/Localizable.strings"
    next if variant_group.files.any? { |f| f.path == lproj_path }
    file_ref = variant_group.new_file(lproj_path)
    file_ref.name = lang
  end
  ext.resources_build_phase.add_file_reference(variant_group, true)

  ext.build_configurations.each do |cfg|
    cfg.build_settings.merge!({
      'PRODUCT_NAME' => name,
      'PRODUCT_BUNDLE_IDENTIFIER' => "#{id}.widgets",
      'INFOPLIST_FILE' => '../modules/bloom-widgets/widget/Info.plist',
      'CODE_SIGN_ENTITLEMENTS' => '../modules/bloom-widgets/widget/Widgets.entitlements',
      'DEVELOPMENT_TEAM' => team, 'CODE_SIGN_STYLE' => 'Automatic',
      'SWIFT_VERSION' => '5.0', 'IPHONEOS_DEPLOYMENT_TARGET' => '17.0',
      'TARGETED_DEVICE_FAMILY' => '1', 'SKIP_INSTALL' => 'YES', 'APPLICATION_EXTENSION_API_ONLY' => 'YES',
      'BLOOM_APP_ID' => id, 'LD_RUNPATH_SEARCH_PATHS' => '$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks'
    })
  end
  project.save
end

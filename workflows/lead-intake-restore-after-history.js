// Restore the validated lead record after the UsernameHistory Sheets upsert.
return [{ json: $('Merge Existing Lead').first().json }];

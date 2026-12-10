import io

path = 'src/main/java/com/company/appointment/medtech/MedtechAppointmentStore.java'
with io.open(path, encoding='utf-8') as handle:
    text = handle.read()

text = text.replace('"MR-1"', '"MT-SG-CT"')
text = text.replace('"US-1"', '"MT-SG-US"')
text = text.replace('"CT-1"', '"MT-SG-CT"')

with io.open(path, 'w', encoding='utf-8') as handle:
    handle.write(text)
print('replaced group codes')

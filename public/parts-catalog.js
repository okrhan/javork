/* Starter reference records: individual factual identifiers from manufacturer product pages. */
const mannUrl='https://www.mann-filter.com/uk-en/catalogue/search-results/product.html/';
const bremboUrl='https://www.bremboparts.com/europe/en/catalogue/';
export const seedParts=[
 ['MANN-FILTER','W 712/95','Yağ filtri','Filtrlər','04E 115 561; 04E 115 561 AC; 04E 115 561 H; 04E 115 561 B; 04E 115 561 D; 04E 115 561 T; 2621 215','','VW Group; Ford',mannUrl+'w712/95_mann-filter.html'],
 ['MANN-FILTER','W 719/30','Yağ filtri','Filtrlər','','4011558730307','Audi A3; A6; VW Golf III; Passat B3/B4',mannUrl+'w719/30_mann-filter.html'],
 ['MANN-FILTER','C 35 154','Hava filtri','Filtrlər','1K0 129 620 D; 3C0 129 620 B; 1K0 129 620 G; 1K0 129 620 F; 3C0 129 620 A; 5C0 129 620','4011558222000','Audi Q3; VW Jetta III; Passat B6; Tiguan I',mannUrl+'c35154_mann-filter.html'],
 ['MANN-FILTER','C 35 154/1','Hava filtri (soyuq iqlim)','Filtrlər','','4011558222109','VW Golf V; Jetta III; Passat B6; Tiguan I',mannUrl+'c35154/1_mann-filter.html'],
 ['MANN-FILTER','HU 719/7 x','Yağ filtri','Filtrlər','','4011558293307','VW Golf V; Passat B6; Polo IV; Skoda Fabia I',mannUrl+'hu719/7x_mann-filter.html'],
 ['MANN-FILTER','CUK 2939/1','Salon filtri (aktiv karbon)','Filtrlər','','4011558405304','Audi A3 8P; VW Golf V/VI; sağ sükan',mannUrl+'cuk2939/1_mann-filter.html'],
 ['MANN-FILTER','WK 853/17','Dizel yanacaq filtri','Filtrlər','','4011558948603','Audi A4 B6/B7',mannUrl+'wk853/17_mann-filter.html'],
 ['Brembo','P 85 126','Ön əyləc bəndi','Əyləc sistemi','','8020584103999','',bremboUrl+'pad/P_85_126'],
 ['Brembo','P 50 128','Ön əyləc bəndi','Əyləc sistemi','','8020584081204','',bremboUrl+'pad/P_50_128'],
 ['Brembo','P 50 115','Ön əyləc bəndi','Əyləc sistemi','','8020584110188','',bremboUrl+'pad/P_50_115'],
 ['Brembo','P 50 137','Ön əyləc bəndi','Əyləc sistemi','','8020584068397','',bremboUrl+'pad/P_50_137'],
 ['Brembo','P 50 119','Ön əyləc bəndi','Əyləc sistemi','','8020584112472','',bremboUrl+'pad/P_50_119'],
 ['Brembo','P 50 177','Ön əyləc bəndi','Əyləc sistemi','','8020584126417','',bremboUrl+'pad/P_50_177'],
 ['Brembo','08.A202.10','Arxa əyləc diski','Əyləc sistemi','','8020584015889','',bremboUrl+'disc/08-A202-10'],
 ['Brembo','09.8601.10','Ön əyləc diski','Əyləc sistemi','','8020584860113','',bremboUrl+'disc/09-8601-10'],
 ['Brembo','09.A330.10','Ön əyləc diski','Əyləc sistemi','','8020584016817','',bremboUrl+'disc/09-A330-10'],
 ['Brembo','09.7825.10','Ön əyləc diski','Əyləc sistemi','','8020584782514','',bremboUrl+'disc/09-7825-10'],
 ['Brembo','09.9159.10','Ön əyləc diski','Əyləc sistemi','','8020584915912','',bremboUrl+'disc/09-9159-10'],
 ['NGK','DILKAR7C9H','Alışdırma şamı','Elektrik sistemi','22 40 11K C1C','','Renault','https://www.ngkntk.com/fileadmin/user_upload/ngk-spark-plug_catalogue_sparkplugsglowplugs_2021-2022.pdf#page=617'],
 ['NGK','ILKAR7F7G','Alışdırma şamı','Elektrik sistemi','22401-2047R','','Renault','https://www.ngkntk.com/fileadmin/user_upload/ngk-spark-plug_catalogue_sparkplugsglowplugs_2021-2022.pdf#page=617'],
 ['NGK','PLZKAR6A-11','Alışdırma şamı','Elektrik sistemi','22 40 1EA 015','','Renault','https://www.ngkntk.com/fileadmin/user_upload/ngk-spark-plug_catalogue_sparkplugsglowplugs_2021-2022.pdf#page=617'],
 ['NGK','DILKAR6A11','Alışdırma şamı','Elektrik sistemi','22 40 1JA 01B','','Renault','https://www.ngkntk.com/fileadmin/user_upload/ngk-spark-plug_catalogue_sparkplugsglowplugs_2021-2022.pdf#page=617']
].map(([brand,sku,name,cat,oem,barcode,fit,source],i)=>({id:'ref-'+i,brand,sku,name,cat,oem,barcode,fit,source}));
